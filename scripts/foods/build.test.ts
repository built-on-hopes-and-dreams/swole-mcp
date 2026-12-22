// The food catalogue build (lifestyle 2.5, ADR 0053): nutrient keys and units, ids, families, recipe
// values from ingredients, revisions numbered by the lock (a changed value is a new revision, and so
// is every recipe that uses it), the seed on Postgres (immutable revisions, a re-run changes nothing,
// a food that left is archived), and the acceptance scripts on a pack built from the shipped data.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { EMBEDDING_MODEL, KCAL, foodSearchText, packVector, textHash, type VectorPack } from '@swole/shared';
import { PG_BIN, schemaFiles, startPg, type Pg } from '../../apps/api/src/db/pg-harness.ts';
import { GOLDEN_TARGET, runAcceptance } from './accept.ts';
import { EMPTY_LOCK, buildFoods, catalogueItems, familyKey, foodIdOf, loadSource, mapNutrients, seedSql, vectorSeed, writePack, type Item } from './build.ts';
import { foodVectorTexts, packFoodVectors } from './embed.ts';

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  kind: 'food',
  sourceId: 'cofid',
  sourceRef: id,
  name: id,
  basisAmount: 100,
  basisUnit: 'g',
  yieldG: null,
  servings: null,
  values: { energy_j: 400_000, protein_g: 10 },
  ingredients: [],
  sourceNote: null,
  portions: [],
  aliases: [],
  familyId: null,
  familyMain: false,
  replacedBy: null,
  retired: false,
  ...over,
});

describe('source rows', () => {
  test('energy in J, our nutrient keys, ash dropped, negative or missing values left out', () => {
    assert.deepEqual(mapNutrients({ energy_kcal: 100, fiber_g: 2, fat_saturated_g: 1, vitamin_a_rae_ug: 5, ash_g: 1, protein_g: -1 }), {
      energy_j: 100 * KCAL,
      fibre_g: 2,
      saturated_fat_g: 1,
      vitamin_a_ug: 5,
    });
    assert.throws(() => mapNutrients({ unobtainium_mg: 1 }), /unknown nutrient/);
  });
  test('ids per dataset; AFCD is not carried (share-alike, O-2)', () => {
    assert.equal(foodIdOf('cofid:12-495'), 'f-cofid-12-495');
    assert.equal(foodIdOf('bls:H730032'), 'f-bls-h730032');
    assert.equal(foodIdOf('usda-fdn:2512373'), 'f-usda-fdc-2512373');
    assert.equal(foodIdOf('swiss:1'), 'f-fsvo-1');
    assert.equal(foodIdOf('afcd:F000002'), null);
  });
  test('family keys: words sorted and singular, cooking state and repeated words kept', () => {
    assert.equal(familyKey('Eggs, whole, raw'), familyKey('Egg whole raw'));
    assert.notEqual(familyKey('Egg, whole, boiled'), familyKey('Egg, whole, raw'));
    assert.notEqual(familyKey('Potatoes, boiled, cooked in skin, without salt'), familyKey('Potatoes, boiled, cooked without skin, without salt'));
  });
});

describe('the shipped catalogue', () => {
  const items = catalogueItems(loadSource());
  const byId = new Map(items.map((i) => [i.id, i]));
  test('375 Indian dishes as recipes of catalogue foods, each citing its ingredients', () => {
    const dishes = items.filter((i) => i.id.startsWith('f-in-') && !i.id.startsWith('f-in-ing-'));
    assert.equal(dishes.length, 375);
    for (const d of dishes) {
      assert.equal(d.kind, 'recipe');
      assert.ok(d.ingredients.every((g) => byId.has(g.foodId)), d.id);
      assert.match(d.sourceNote!, /nutritionist review pending/);
    }
  });
  test('a dish is the sum of its ingredients per 100 g of its cooked weight', () => {
    const roti = byId.get('f-in-plain-rice')!;
    const rice = byId.get(roti.ingredients[0]!.foodId)!;
    // plain rice is cooked rice alone: the same values per 100 g
    assert.equal(roti.ingredients.length, 1);
    assert.ok(Math.abs(roti.values.energy_j! - rice.values.energy_j!) < 1);
  });
  test('raw ingredients a dish cooks take their USDA retention and Bognár yield; cooked rows and uncooked dishes do not', () => {
    const vitC = (id: string) => byId.get(id)!.values.vitamin_c_mg!;
    const gobi = byId.get('f-in-gobi-masala')!;
    const cauli = gobi.ingredients.find((g) => g.foodId === 'f-usda-sr-169986')!;
    assert.equal(cauli.amount, 200, 'a sabzi stews the raw cauliflower');
    assert.match(gobi.sourceNote!, /cauliflower_raw 200 g \(usda-sr 169986; retention 3776; yield 0\.92\)/);
    assert.match(gobi.sourceNote!, /onion 40 g \([^)]*retention 3456; yield 0\.83\)/);
    // The cooked weight: raw parts at their yields, the rest as weighed.
    const expectYield = gobi.ingredients.reduce((a, g) => a + g.amount * (g.foodId === 'f-usda-sr-169986' ? 0.92 : g.foodId === 'f-usda-sr-170000' ? 0.83 : 1), 0);
    assert.ok(Math.abs(gobi.yieldG! - expectYield) < 0.01, `${gobi.yieldG} vs ${expectYield}`);
    // Vitamin C: each part times its retention (3776 other vegetables 85 %, 3456 roots and bulbs 75 %), per 100 g of the cooked weight.
    const factor: Record<string, number> = { 'f-usda-sr-169986': 0.85, 'f-usda-sr-170000': 0.75, 'f-usda-sr-170457': 0.85, 'f-usda-sr-169230': 0.75, 'f-usda-sr-169231': 0.75 };
    const c = gobi.ingredients.reduce((a, g) => a + (vitC(g.foodId) * g.amount * (factor[g.foodId] ?? 1)) / 100, 0);
    assert.ok(Math.abs(gobi.values.vitamin_c_mg! - (c * 100) / gobi.yieldG!) < 1e-3, `${gobi.values.vitamin_c_mg} vs ${(c * 100) / gobi.yieldG!}`);
    // A salad cooks nothing: its vitamin C is the plain sum.
    const k = byId.get('f-in-kachumber')!;
    const plain = k.ingredients.reduce((a, g) => a + (vitC(g.foodId) * g.amount) / 100, 0);
    assert.ok(Math.abs(k.values.vitamin_c_mg! - (plain * 100) / k.yieldG!) < 1e-3);
    assert.doesNotMatch(k.sourceNote!, /retention/);
  });
  test('supplements per tablet where labels state a strength; whey per 100 g of its source row', () => {
    assert.deepEqual([byId.get('f-supp-vitamin-d3-60000')!.basisUnit, byId.get('f-supp-vitamin-d3-60000')!.values.vitamin_d_ug], ['unit', 1500]);
    assert.equal(byId.get('f-supp-whey-protein-concentrate')!.basisUnit, 'g');
  });
  test('names fit the schema and every family has one main', () => {
    assert.ok(items.every((i) => i.name.length <= 120));
    const mains = new Map<string, number>();
    for (const i of items) if (i.familyId) mains.set(i.familyId, (mains.get(i.familyId) ?? 0) + (i.familyMain ? 1 : 0));
    assert.ok([...mains.values()].every((n) => n === 1));
  });
});

describe('revisions', () => {
  const egg = item('f-cofid-egg');
  const dish = item('f-in-egg-dish', { kind: 'recipe', sourceId: 'indian_set', ingredients: [{ foodId: 'f-cofid-egg', amount: 50 }], yieldG: 50 });
  const other = item('f-cofid-other');
  const first = buildFoods({ items: [dish, egg, other], lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01' });
  test('a first build is release 1, every food at revision 1', () => {
    assert.equal(first.version, 1);
    assert.deepEqual(first.foods.map((f) => [f.id, f.revision, f.catalogRev]), [['f-cofid-egg', 1, 1], ['f-cofid-other', 1, 1], ['f-in-egg-dish', 1, 1]]);
    assert.deepEqual(first.foods.find((f) => f.id === 'f-in-egg-dish')!.ingredientRefs, [{ foodId: 'f-cofid-egg', revision: 1, amount: 50 }]);
  });
  test('the same input is the same release', () => {
    const again = buildFoods({ items: [dish, egg, other], lock: first.lock, retired: [], replacements: {}, today: '2026-12-09' });
    assert.equal(again.version, 1);
    assert.equal(again.foods[0]!.createdAt, '2026-12-01T00:00:00.000Z');
  });
  test('a changed value is a new revision, and so is each recipe using it; an alias alone keeps the revision', () => {
    const next = buildFoods({
      items: [dish, { ...egg, values: { energy_j: 410_000, protein_g: 10 } }, { ...other, aliases: [{ alias: 'another', lang: 'en' }] }],
      lock: first.lock,
      retired: [],
      replacements: {},
      today: '2026-12-10',
    });
    assert.equal(next.version, 2);
    assert.deepEqual(next.foods.map((f) => [f.id, f.revision, f.catalogRev]), [['f-cofid-egg', 2, 2], ['f-cofid-other', 1, 2], ['f-in-egg-dish', 2, 2]]);
    assert.equal(next.foods.find((f) => f.id === 'f-cofid-other')!.createdAt, '2026-12-01T00:00:00.000Z');
  });
  test('a food that leaves needs a tombstone, and a replacement must be current', () => {
    assert.throws(() => buildFoods({ items: [egg, other], lock: first.lock, retired: [], replacements: {} }), /no tombstone/);
    const gone = buildFoods({ items: [egg, other], lock: first.lock, retired: [dish], replacements: { 'f-in-egg-dish': 'f-cofid-egg' }, today: '2026-12-11' });
    const t = gone.foods.find((f) => f.id === 'f-in-egg-dish')!;
    assert.deepEqual([t.retired, t.replacedBy, t.revision], [true, 'f-cofid-egg', 1]);
    assert.throws(() => buildFoods({ items: [egg, other], lock: first.lock, retired: [dish], replacements: { 'f-in-egg-dish': 'f-in-nowhere' } }), /not in the catalogue/);
  });
});

describe('food meaning vectors (npm run foods:embed)', () => {
  const egg = item('f-cofid-egg', { aliases: [{ alias: 'anda', lang: 'hinglish' }] });
  const other = item('f-cofid-other');
  const vec = (k: number) => Array.from({ length: EMBEDDING_MODEL.dims }, (_, i) => Math.sin((i + 1) * k));
  const plain = buildFoods({ items: [egg, other], lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01', vectors: null });
  const texts = foodVectorTexts(plain.version, [egg, other].map((f) => ({ id: f.id, name: f.name, aliases: f.aliases.map((a) => a.alias) })));
  const vectors: VectorPack = packFoodVectors(texts, { model: EMBEDDING_MODEL.id, version: plain.version, rows: { 'f-cofid-egg': vec(1), 'f-cofid-other': vec(2) }, probes: Object.fromEntries(texts.probes.map((p, i) => [p, vec(i + 3)])) });
  test('texts are each food’s name and aliases, embedded with the phone’s model', () => {
    assert.equal(texts.model, EMBEDDING_MODEL.id);
    assert.deepEqual(texts.rows.find((r) => r.id === 'f-cofid-egg'), { id: 'f-cofid-egg', text: 'f-cofid-egg. anda', textHash: textHash(foodSearchText({ name: 'f-cofid-egg', aliases: ['anda'] })) });
    assert.throws(() => packFoodVectors(texts, { model: 'other', version: 1, rows: {}, probes: {} }), /expected/);
  });
  test('without vectors: no vector seed, the pack is the release (words only)', () => {
    assert.equal(Object.keys(plain.files).some((f) => /vectors-/.test(f)), false);
    assert.equal(plain.packHash, plain.hash);
  });
  test('with vectors: the pack and a seed carry them; a food whose text changed fails the build', () => {
    const b = buildFoods({ items: [egg, other], lock: plain.lock, retired: [], replacements: {}, today: '2026-12-01', vectors });
    assert.equal(b.version, plain.version, 'vectors are not a new release of the foods');
    assert.notEqual(b.packHash, b.hash);
    const seed = vectorSeed(b.version, vectors, b.foods);
    assert.ok(Object.keys(b.files).some((f) => f.endsWith(seed.name)));
    assert.match(seed.name, /^20_foods_v1\.vectors-[0-9a-f]{8}\.sql$/);
    const dir = mkdtempSync(join(tmpdir(), 'swole-vectors-'));
    try {
      writePack(b, join(dir, 'pack.db'));
      const db = new DatabaseSync(join(dir, 'pack.db'), { readOnly: true });
      // Base64 text, as the catalogue deltas bring a vector (the API sends bytea as base64): one form on the phone.
      const rows = db.prepare(`SELECT food_id, model, typeof(data) AS t, data FROM food_search_vectors ORDER BY food_id`).all() as { food_id: string; model: string; t: string; data: string }[];
      db.close();
      assert.ok(rows.every((r) => r.t === 'text'));
      assert.deepEqual(rows.map((r) => ({ food_id: r.food_id, model: r.model, n: Buffer.from(r.data, 'base64').length })), [
        { food_id: 'f-cofid-egg', model: EMBEDDING_MODEL.id, n: EMBEDDING_MODEL.dims },
        { food_id: 'f-cofid-other', model: EMBEDDING_MODEL.id, n: EMBEDDING_MODEL.dims },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    assert.throws(() => buildFoods({ items: [{ ...egg, aliases: [{ alias: 'ande', lang: 'hinglish' }] }, other], lock: plain.lock, retired: [], replacements: {}, vectors }), /need new vectors/);
  });
  test('the vectors seed stores packed vectors as their bytes', () => {
    assert.ok(vectorSeed(1, vectors, plain.foods).sql.includes(`'${EMBEDDING_MODEL.id}'`));
    assert.deepEqual(packVector(vec(1)), { scale: vectors.rows['f-cofid-egg']!.scale, data: vectors.rows['f-cofid-egg']!.data });
  });
});

describe('food seed on Postgres', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const egg = item('f-cofid-egg', { aliases: [{ alias: 'anda', lang: 'hinglish' }], portions: [{ measureId: 'piece', label: 'Piece', basisAmount: 50 }] });
  const dish = item('f-in-egg-dish', { kind: 'recipe', sourceId: 'indian_set', ingredients: [{ foodId: 'f-cofid-egg', amount: 50 }], yieldG: 50 });
  const v1 = buildFoods({ items: [dish, egg], lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01' });
  const state = () =>
    pg.json<{ id: string; rev: number; cur: number; revisions: number; archived: boolean }[]>(
      `select json_agg(json_build_object('id', f.id, 'rev', f.catalog_rev, 'cur', f.current_revision, 'archived', f.archived_at is not null,
         'revisions', (select count(*) from app.food_revisions r where r.food_id = f.id)) order by f.id) from app.foods f where f.id like 'f-%';`,
    );
  before(async () => {
    pg = await startPg({ schema: false });
    for (const f of schemaFiles().filter((f) => !/20_foods/.test(f))) pg.sql(readFileSync(f, 'utf8'));
    pg.sql(seedSql(1, v1.foods));
  });
  after(() => pg?.stop());

  test('a new revision is added beside the old one, a re-run changes nothing, a food that left is archived', () => {
    assert.deepEqual(state(), [
      { id: 'f-cofid-egg', rev: 1, cur: 1, revisions: 1, archived: false },
      { id: 'f-in-egg-dish', rev: 1, cur: 1, revisions: 1, archived: false },
    ]);
    const v2 = buildFoods({ items: [dish, { ...egg, values: { energy_j: 420_000 } }], lock: v1.lock, retired: [], replacements: {}, today: '2026-12-02' });
    const sql2 = seedSql(2, v2.foods);
    pg.sql(sql2);
    const stamp = pg.sql(`select string_agg(xmin::text, ',' order by id) from app.foods where id like 'f-%';`);
    pg.sql(sql2);
    assert.equal(pg.sql(`select string_agg(xmin::text, ',' order by id) from app.foods where id like 'f-%';`), stamp, 're-run touched rows');
    assert.deepEqual(state(), [
      { id: 'f-cofid-egg', rev: 2, cur: 2, revisions: 2, archived: false },
      { id: 'f-in-egg-dish', rev: 2, cur: 2, revisions: 2, archived: false },
    ]);
    assert.equal(pg.sql(`select ingredient_revision from app.recipe_ingredients where food_id = 'f-in-egg-dish' and revision = 2;`), '2');
    assert.equal(pg.sql(`select alias from app.food_aliases where food_id = 'f-cofid-egg';`), 'anda');
    pg.sql(seedSql(3, buildFoods({ items: [{ ...egg, values: { energy_j: 420_000 } }], lock: v2.lock, retired: [dish], replacements: {}, today: '2026-12-03' }).foods));
    assert.equal(state().find((f) => f.id === 'f-in-egg-dish')!.archived, true);
  });
});

describe('acceptance on the shipped data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-foods-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  test('the 350-food list and the golden set meet their bars on a pack built from data/foods', () => {
    const build = buildFoods();
    writePack(build, join(dir, 'pack.db'));
    const r = runAcceptance(() => {}, join(dir, 'pack.db'));
    assert.equal(r.listOk, true);
    assert.ok(r.goldenRate >= GOLDEN_TARGET, `golden ${r.goldenRate}`);
  });
});
