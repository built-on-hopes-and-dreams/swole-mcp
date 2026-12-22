// The food pack on the phone (ADR 0053): a fresh catalogue copies the pack's rows and indexes them;
// search finds words, Hinglish spellings and aliases, shows one food per family, ranks the user's own
// history first; a later release re-indexes the foods it replaces, and an archived food leaves search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATALOGUE_ACCOUNT } from '@swole/shared';
import { EMPTY_LOCK, buildFoods, foodRows, writePack, type Item } from '../../../../scripts/foods/build.ts';
import { testEngine } from '../../test/node-sqlite';
import { applyRelease, catalogRev } from './catalog';
import { searchFoods } from './foodSearch';

const item = (id: string, name: string, over: Partial<Item> = {}): Item => ({
  id, kind: 'food', sourceId: 'cofid', sourceRef: null, name, basisAmount: 100, basisUnit: 'g', yieldG: null, servings: null,
  values: { energy_j: 600_000, protein_g: 12 }, ingredients: [], sourceNote: null, portions: [], aliases: [],
  familyId: null, familyMain: false, replacedBy: null, retired: false, ...over,
});

test('the pack fills the catalogue; search, families, history and releases', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-pack-'));
  try {
    const items = [
      item('f-cofid-egg', 'Egg, whole, boiled', { familyId: 'fam-egg', familyMain: true }),
      item('f-usda-sr-egg', 'Egg, whole, boiled', { sourceId: 'usda_sr', familyId: 'fam-egg', aliases: [{ alias: 'anda', lang: 'hinglish' }] }),
      item('f-in-dal-makhani', 'Dal makhani', { kind: 'recipe', sourceId: 'indian_set', ingredients: [{ foodId: 'f-cofid-egg', amount: 10 }], yieldG: 10 }),
      item('f-cofid-milk', 'Milk, whole'),
      item('f-cofid-milk-choc', 'Milk chocolate'),
    ];
    const build = buildFoods({ items, lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01' });
    writePack(build, join(dir, 'pack.db'));
    const { sql } = testEngine('00000000-0000-4000-8000-0000000000aa', { packs: [{ path: join(dir, 'pack.db'), domain: 'foods' }] });
    assert.equal(catalogRev(sql, 'foods'), 1);
    assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM cat.foods')!.n, 5);
    const owner = '00000000-0000-4000-8000-0000000000aa';
    const ids = (q: string, history?: Parameters<typeof searchFoods>[3]) => searchFoods(sql, owner, q, history).map((r) => r.id);

    // One per family: the main for plain words, the member that carries the alias for the alias.
    assert.deepEqual(ids('egg boiled'), ['f-cofid-egg']);
    assert.deepEqual(ids('anda'), ['f-usda-sr-egg']);
    // A Hinglish spelling finds the dish through trigrams.
    assert.equal(ids('dal makhni')[0], 'f-in-dal-makhani');
    // The plain food first; the user's own history outranks it.
    assert.equal(ids('milk')[0], 'f-cofid-milk');
    assert.equal(ids('milk', { history: new Map([['f-cofid-milk-choc', { daysAgo: [0, 1, 2] }]]) })[0], 'f-cofid-milk-choc');

    // A later release replaces a food whole and re-indexes it; an archived food leaves search.
    const rows = foodRows(build.foods);
    const milk = rows.foods.find((f) => f.id === 'f-cofid-milk')!;
    const milkRev = rows.food_revisions.find((r) => r.food_id === 'f-cofid-milk')!;
    const egg = rows.foods.find((f) => f.id === 'f-cofid-egg')!;
    sql.execSync('BEGIN'); // the engine applies a release inside its transaction
    applyRelease(sql, {
      domain: 'foods', rev: 2, since: 1,
      tables: {
        foods: [{ ...milk, catalog_rev: 2, current_revision: 2, seq: 0, version: 0 }, { ...egg, catalog_rev: 2, archived_at: '2026-12-02T00:00:00.000Z', seq: 0, version: 0 }],
        food_revisions: [{ ...milkRev, seq: 0 }, { ...milkRev, revision: 2, name: 'Doodh, full cream', catalog_rev: 2, seq: 0 }, ...rows.food_revisions.filter((r) => r.food_id === 'f-cofid-egg').map((r) => ({ ...r, seq: 0 }))],
        recipe_ingredients: [], food_portions: [], food_aliases: [], food_search_vectors: [],
      },
    });
    sql.execSync('COMMIT');
    assert.equal(catalogRev(sql, 'foods'), 2);
    assert.deepEqual(ids('doodh'), ['f-cofid-milk']);
    assert.deepEqual(ids('egg boiled'), ['f-usda-sr-egg'], 'the archived main leaves; its family shows the next member');
    assert.equal(sql.getFirstSync<{ owner_id: string }>(`SELECT owner_id FROM cat.foods WHERE id = 'f-cofid-milk'`)!.owner_id, CATALOGUE_ACCOUNT);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('meaning (layer 2): the pack’s vectors find a food no word matches, and add to the score; a stale vector is never used', async () => {
  const { foodVectorTexts, packFoodVectors } = await import('../../../../scripts/foods/embed.ts');
  const { vectorFoods } = await import('../../../../scripts/foods/build.ts');
  const { EMBEDDING_MODEL, AGREEMENT_PROBES, FOOD_MEANING } = await import('@swole/shared');
  const { foodMeaningIndex } = await import('./foodMeaning');
  const dir = mkdtempSync(join(tmpdir(), 'swole-pack-'));
  try {
    const items = [item('f-cofid-curd', 'Curd'), item('f-cofid-milk', 'Milk, whole'), item('f-cofid-rice', 'Rice, boiled')];
    // Each food points along its own axis; the query "yogurt" points mostly along curd's.
    const axis = (i: number, w = 1) => Array.from({ length: EMBEDDING_MODEL.dims }, (_, j) => (j === i ? w : 0));
    const plain = buildFoods({ items, lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01', vectors: null });
    const texts = foodVectorTexts(plain.version, vectorFoods(plain.foods));
    const vectors = packFoodVectors(texts, {
      model: texts.model,
      version: texts.version,
      rows: { 'f-cofid-curd': axis(0), 'f-cofid-milk': axis(1), 'f-cofid-rice': axis(2) },
      probes: Object.fromEntries(AGREEMENT_PROBES.map((p) => [p, axis(3)])),
    });
    const build = buildFoods({ items, lock: EMPTY_LOCK, retired: [], replacements: {}, today: '2026-12-01', vectors });
    writePack(build, join(dir, 'pack.db'));
    const owner = '00000000-0000-4000-8000-0000000000aa';
    const { sql } = testEngine(owner, { packs: [{ path: join(dir, 'pack.db'), domain: 'foods' }] });
    const index = foodMeaningIndex(sql, owner, catalogRev(sql, 'foods'), EMBEDDING_MODEL.id);
    assert.equal(index.size, 3);
    const yogurt = axis(0, 0.9).map((x, j) => (j === 1 ? 0.3 : x));
    const near = index.nearest(yogurt);
    assert.deepEqual([...near.keys()], ['f-cofid-curd'], `only foods from FOOD_MEANING.floor (${FOOD_MEANING.floor}) up`);
    assert.deepEqual(searchFoods(sql, owner, 'yogurt').map((r) => r.id), [], 'words alone find nothing');
    assert.deepEqual(searchFoods(sql, owner, 'yogurt', { meaning: near }).map((r) => r.id), ['f-cofid-curd']);
    // A word match still counts, and meaning adds to it: "milk" with a query vector between milk and curd lists both, milk first.
    const both = index.nearest(axis(0, 1).map((x, j) => (j === 1 ? 0.95 : x)));
    assert.deepEqual(searchFoods(sql, owner, 'milk', { meaning: both }).map((r) => r.id), ['f-cofid-milk', 'f-cofid-curd']);

    // A food renamed by a later release keeps its old vector until it is embedded again: not used.
    sql.runSync(`UPDATE cat.food_revisions SET name = 'Dahi' WHERE food_id = 'f-cofid-curd'`);
    assert.equal(foodMeaningIndex(sql, owner, catalogRev(sql, 'foods') + 1, EMBEDDING_MODEL.id).size, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('meaning covers the user’s own foods: embedded on the phone with the query’s model, found by meaning, re-embedded when renamed, dropped when gone', async () => {
  const { EMBEDDING_MODEL } = await import('@swole/shared');
  const { embedOwnFoods, foodMeaningIndex, foodMeaningSource, ownFoodsToEmbed } = await import('./foodMeaning');
  const { lifestyleEngine } = await import('../../test/lifestyle-kit');
  const { engine } = lifestyleEngine({ now: () => new Date('2026-12-20T06:00:00.000Z') });
  const axis = (i: number) => Float32Array.from({ length: EMBEDDING_MODEL.dims }, (_, j) => (j === i ? 1 : 0));
  // A stand-in model: "ladoo" and "sweet" point one way, everything else another.
  const embedded: string[] = [];
  const embedder = { model: EMBEDDING_MODEL.id, embed: async (text: string) => (embedded.push(text), /ladoo|laddu|sweet/i.test(text) ? axis(7) : axis(8)) };
  await engine.run('create_food', { kind: 'food', name: 'Mum’s ladoo', values: { energy_j: 1.8e6 } });
  const foodId = String(engine.read('foods', { archived_at: null })[0]!.id);
  assert.deepEqual(ownFoodsToEmbed(engine.sql, engine.owner, embedder.model).map((f) => f.id), [foodId]);
  assert.equal(await embedOwnFoods(engine.sql, engine.owner, embedder), 1);
  assert.equal(await embedOwnFoods(engine.sql, engine.owner, embedder), 0, 'nothing left to embed');
  const rev = engine.catalogRev('foods');
  const source = foodMeaningSource(engine.sql, engine.owner, () => rev, embedder);
  const near = (await source.nearest('a sweet'))!;
  assert.ok(near.has(foodId), 'found by meaning');
  assert.deepEqual(searchFoods(engine.sql, engine.owner, 'a sweet').map((r) => r.id).includes(foodId), false, 'words alone miss it');
  assert.ok(searchFoods(engine.sql, engine.owner, 'a sweet', { meaning: near }).some((r) => r.id === foodId), 'meaning brings it in');
  // Renamed: its old vector no longer counts until it is embedded again.
  await engine.run('update_food', { foodId, name: 'Besan laddu' });
  assert.ok(!foodMeaningIndex(engine.sql, engine.owner, rev, embedder.model).nearest(axis(7)).has(foodId));
  assert.equal(await embedOwnFoods(engine.sql, engine.owner, embedder), 1);
  assert.ok(foodMeaningIndex(engine.sql, engine.owner, rev, embedder.model).nearest(axis(7)).has(foodId));
  // A vector of another model is never mixed in.
  assert.equal(foodMeaningIndex(engine.sql, engine.owner, rev, 'another-model').nearest(axis(7)).has(foodId), false);
  // Gone: its vector leaves too.
  await engine.run('delete_food', { foodId });
  await embedOwnFoods(engine.sql, engine.owner, embedder);
  assert.equal(engine.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM main.food_vectors')!.n, 0);
});
