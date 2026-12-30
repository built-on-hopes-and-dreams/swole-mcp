// Diet, body and sleep commands on the in-memory store (db/mem-tx.ts): input rules, versions, undo,
// scopes, proposed plans, and that no agent command returns photo or cycle rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CATALOGUE_ACCOUNT } from '../db/registry.ts';
import { MemDb, runMem } from '../db/mem-tx.ts';
import type { TxActor } from '../db/tx.ts';
import type { Food } from '../db/lifestyle-aggregates.ts';
import { DEFAULT_PRIVACY } from '../social.ts';
import { KCAL } from '../lifestyle-constants.ts';
import { AGENT_COMMANDS, AGENT_SCOPES, COMMANDS, CommandError, HEALTH_DATA_WRITES, commandByName, commandReadClass } from './index.ts';
import { CONSENT_NOTICES } from '../consents.ts';
import { HEALTH_DATA_TABLES } from './health.ts';
import { SCOPE_OF_TABLE } from '../db/scopes.gen.ts';

const OWNER = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const SOURCE = '11111111-1111-4111-8111-111111111111';
const AGENT: TxActor = { kind: 'agent', id: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
const APP: TxActor = { kind: 'app', id: '00000000-0000-4000-8000-0000000000c1', name: 'Swole app', scopes: AGENT_SCOPES };

const catFood = (id: string, name: string, values: Food['current']['values'], portions: Food['portions'] = []): Food => ({
  id,
  kind: 'food',
  barcode: null,
  sourceId: 'cofid',
  sourceRef: null,
  updatedAt: null,
  current: { revision: 1, name, brand: null, basisAmount: 100, basisUnit: 'g', yieldG: null, servings: null, values, ingredients: [], createdAt: '2026-01-01T00:00:00.000Z', sourceNote: null },
  portions,
});

const ROTI_PORTION = '22222222-2222-4222-8222-222222222222';
/** A local time in India (UTC+05:30), as the phone and agents send it. */
const AT = '2026-12-14T13:05:00+05:30';

function store(start = '2026-12-14T16:00:00.000Z', birthDate = '1995-05-01') {
  const db = new MemDb();
  db.seed('food', catFood('f-roti', 'Roti', { energy_j: 1_200_000, protein_g: 9, fat_g: 4, carbohydrate_g: 48, fibre_g: 6 }, [{ id: ROTI_PORTION, measureId: 'roti', label: 'Roti', basisAmount: 40 }]), CATALOGUE_ACCOUNT, { catalog_rev: 1 });
  db.seed('food', catFood('f-dal', 'Dal, cooked', { energy_j: 480_000, protein_g: 7, fat_g: 1, carbohydrate_g: 16, fibre_g: 4, iron_mg: 2 }), CATALOGUE_ACCOUNT, { catalog_rev: 1 });
  db.seed('profile', { username: 'me', displayName: 'Me', avatarPath: null, providerAvatarUrl: null, birthDate, sex: 'male', units: { system: 'metric', custom: {} }, setCounts: {}, onboardedAt: start, createdAt: start }, OWNER);
  db.seed('privacy', { ...DEFAULT_PRIVACY, bio: '' }, OWNER);
  db.seed(
    'lifestyle_settings',
    { dietType: null, calcBasis: null, activityFactor: null, stepTarget: null, sleepNeedS: null, measurementCadenceDays: null, hideNumbers: false, glassM3: 0.00025, bottleM3: null, proteinPerMealG: null, rateWindowDays: 14, cycleMarkersEnabled: false, workoutMakesTrainingDay: false, referenceSet: 'icmr_nin_2020', workDays: [1, 2, 3, 4, 5], trackedMeasurements: [], sourcePreferences: [], reminders: [] },
    OWNER,
  );
  db.table('data_sources').set(JSON.stringify([OWNER, SOURCE]), { owner_id: OWNER, id: SOURCE, kind: 'manual', package_name: null, label: 'Entered by hand', seq: 0, version: 0 });
  db.seed('body_measurement', { id: '33333333-3333-4333-8333-333333333333', at: '2026-01-01T08:00:00.000+05:30', kind: 'height', side: 'none', pose: 'none', value: 1.8, method: 'manual', sourceId: SOURCE, externalId: null, note: '' }, OWNER);
  // The user agreed to the health-data notice (DPDP): lifestyle writes need it.
  db.table('consents').set(JSON.stringify([OWNER, 'c0']), { owner_id: OWNER, id: 'c0', purpose: 'health_data', notice_version: '2026-12-21', granted_at: '2026-01-01T00:00:00.000Z', withdrawn_at: null, seq: 0, version: 0 });
  let clock = Date.parse(start);
  const run = async (name: string, raw: Record<string, unknown>, o: { actor?: TxActor; now?: string } = {}) => {
    const cmd = commandByName(name);
    assert.ok(cmd, name);
    const actor = o.actor ?? AGENT;
    const keyed = actor.kind === 'agent' && !cmd.annotations.readOnlyHint && !('idempotencyKey' in raw) ? { ...raw, idempotencyKey: randomUUID() } : raw;
    clock += 1000;
    const r = await runMem(db, cmd, keyed, { owner: OWNER, actor, now: o.now ?? new Date(clock).toISOString(), changeId: randomUUID() });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { out: r.output as any, notices: r.notices, changeId: r.changeId };
  };
  const fails = async (name: string, raw: Record<string, unknown>, code: string, path?: string, o: { actor?: TxActor; now?: string } = {}) =>
    assert.rejects(
      () => run(name, raw, o),
      (e: unknown) => e instanceof CommandError && e.code === code && (path === undefined || (e.detail.path ?? []).includes(path)),
      `${name} should fail with ${code}${path ? ` at ${path}` : ''}`,
    );
  return { db, run, fails };
}

test('scopes: lifestyle tools need read:health or a lifestyle write scope; photos and cycle markers are app-only', () => {
  const lifestyle = ['find_foods', 'get_day', 'log_food', 'set_nutrition_plan', 'log_body_fat', 'list_body', 'log_sleep', 'list_sleep'];
  for (const n of lifestyle) assert.equal(commandReadClass(commandByName(n)!), 'health', n);
  for (const n of ['log_cycle_marker', 'set_photo_key', 'record_body_photo', 'delete_body_photo', 'confirm_nutrition_plan', 'update_lifestyle_settings', 'update_meal_slots', 'set_meal_reminder'])
    assert.deepEqual(commandByName(n)!.actors, ['app'], n);
  assert.equal(SCOPE_OF_TABLE.body_photos, null);
  assert.equal(SCOPE_OF_TABLE.cycle_markers, null);
  for (const c of AGENT_COMMANDS) assert.ok(!/photo|cycle/i.test(JSON.stringify((c.output as unknown as { shape: object }).shape ? Object.keys((c.output as unknown as { shape: object }).shape) : [])), c.name);
  for (const c of COMMANDS.filter((x) => x.scopes.some((s) => s.startsWith('write:') && ['write:diet', 'write:body', 'write:sleep'].includes(s)))) assert.ok(c.actors.includes('agent'), c.name);
});

test('log_food: catalogue food by amount and by portion, a quick add, default meal slots, day totals with what is missing', async () => {
  const s = store();
  const r = await s.run('log_food', {
    at: '2026-12-14T13:05:00+05:30',
    items: [{ foodId: 'f-roti', portionId: ROTI_PORTION, quantity: 2 }, { foodId: 'f-dal', amount: 150 }, { quick: { label: 'Chai', values: { energy_j: 300_000 } } }],
  });
  assert.equal(r.out.entries.length, 3);
  const day = (await s.run('get_day', { day: '2026-12-14' })).out;
  assert.deepEqual(day.mealSlots.map((m: { name: string }) => m.name), ['Breakfast', 'Lunch', 'Snacks', 'Dinner']);
  assert.ok(day.entries.every((e: { mealSlotId: string }) => e.mealSlotId === day.mealSlots[1].id), 'by time: lunch');
  const total = (id: string) => day.totals.find((t: { nutrient: string }) => t.nutrient === id);
  assert.equal(total('energy_j').total, 1_200_000 * 0.8 + 480_000 * 1.5 + 300_000);
  assert.equal(total('protein_g').total, 9 * 0.8 + 7 * 1.5);
  assert.equal(total('protein_g').missing, 1, 'the quick add has no protein');
  assert.equal(total('iron_mg').missing, 2);
  assert.equal(total('iron_mg').reference, 19, 'ICMR-NIN 2020 adult male iron');
  // Entries logged together share a time; their order among themselves follows their ids.
  const origins = day.entries.map((e: { foodId: string | null; origin: string }) => `${e.foodId ? 'food' : 'quick'}:${e.origin}`).sort();
  assert.deepEqual(origins, ['food:agent', 'food:agent', 'quick:quick']);
  // A second phone making the default slots makes the same ids.
  assert.equal(s.db.all('meal_slots').length, 4);
});

test('reference values use age by birthday (one rule): 18 on the 18th birthday, not 17.999 years', async () => {
  const s = store('2026-12-20T06:00:00.000Z', '2008-12-20');
  const iron = async (day: string) => (await s.run('get_day', { day })).out.totals.find((t: { nutrient: string }) => t.nutrient === 'iron_mg').reference;
  assert.equal(await iron('2026-12-19'), 26, 'ICMR-NIN 2020 boys 16-18 the day before');
  assert.equal(await iron('2026-12-20'), 19, 'ICMR-NIN 2020 adult male iron from the birthday');
});

test('reference values come from the set the user chose: ICMR-NIN 2020 unless US DRI or EU DRV is picked', async () => {
  const s = store();
  const ref = async (id: string) => (await s.run('get_day', { day: '2026-12-14' })).out.totals.find((t: { nutrient: string }) => t.nutrient === id);
  assert.deepEqual([(await ref('iron_mg')).reference, (await ref('vitamin_k_ug')).reference], [19, null], 'ICMR lists no vitamin K');
  await s.run('update_lifestyle_settings', { referenceSet: 'us_dri' }, { actor: APP });
  const k = await ref('vitamin_k_ug');
  assert.deepEqual([(await ref('iron_mg')).reference, k.reference, k.referenceKind], [8, 120, 'ai'], 'NASEM: men 31-50, iron RDA 8 mg, vitamin K AI 120 ug');
  await s.run('update_lifestyle_settings', { referenceSet: 'eu_drv' }, { actor: APP });
  assert.deepEqual([(await ref('calcium_mg')).reference, (await ref('vitamin_c_mg')).reference], [950, null], 'EFSA: adult calcium 950 mg; vitamin C not entered');
});

test('log_food input rules', async () => {
  const s = store();
  await s.fails('log_food', { items: [{ foodId: 'f-roti', amount: 10 }] }, 'invalid', 'at');
  await s.fails('log_food', { items: [{ foodId: 'f-roti', amount: 10 }], at: '2026-12-14T13:05:00' }, 'invalid', 'at');
  await s.fails('log_food', { items: [{ foodId: 'f-roti' }], at: AT }, 'invalid', 'amount');
  await s.fails('log_food', { items: [{ foodId: 'f-roti', amount: 10, portionId: ROTI_PORTION }], at: AT }, 'invalid', 'amount');
  await s.fails('log_food', { items: [{ quick: { label: 'x', values: { protein_g: 3 } } }], at: AT }, 'invalid', 'energy_j');
  await s.fails('log_food', { items: [{ foodId: 'f-nope', amount: 10 }], at: AT }, 'not_found', 'foodId');
  await s.fails('log_food', { items: [{ foodId: 'f-roti', amount: 10 }], at: '2027-01-01T00:00:00Z' }, 'invalid', 'at');
  await s.fails('log_food', { items: [{ foodId: 'f-roti', amount: 10, extra: 1 }], at: AT }, 'invalid');
});

test('dated writes take the offset where they happened: the local day and slot, never the UTC one', async () => {
  // 01:30 on the 15th in India is 20:00 on the 14th in UTC.
  const s = store('2026-12-14T21:00:00.000Z');
  await s.fails('log_food', { items: [{ foodId: 'f-dal', amount: 100 }] }, 'invalid', 'at');
  await s.run('log_food', { items: [{ foodId: 'f-dal', amount: 100 }], at: '2026-12-15T01:30:00+05:30' });
  assert.equal((await s.run('get_day', { day: '2026-12-15' })).out.entries.length, 1, 'on the local day');
  assert.equal((await s.run('get_day', { day: '2026-12-14' })).out.entries.length, 0, 'not on the UTC day');
  await s.fails('log_water', { glasses: 1 }, 'invalid', 'at');
  await s.run('log_water', { glasses: 1, at: '2026-12-15T01:31:00+05:30' });
  assert.equal(s.db.all('water_entries')[0]!.day, '2026-12-15');
  await s.fails('log_weight', { massKg: 80 }, 'invalid', 'at');
  await s.run('log_weight', { massKg: 80, at: '2026-12-15T01:32:00+05:30' });
  assert.equal(s.db.all('body_measurements').find((m) => m.kind_id === 'weight')!.day, '2026-12-15');
  await s.fails('log_body_fat', { fraction: 0.2, method: 'scale' }, 'invalid', 'at');
  await s.fails('log_measurements', { readings: [{ kind: 'neck', value: 0.38 }] }, 'invalid', 'at');
  // A stack is logged on the local day of `at`, at `at`.
  const slots = (await s.run('get_day', { day: '2026-12-15' })).out.mealSlots;
  const st = (await s.run('create_stack', { name: 'Night', items: [{ foodId: 'f-dal', amount: 10 }], mealSlotId: slots[3].id, localTime: '01:00' })).out.stack;
  await s.fails('log_stack', { stackId: st.id }, 'invalid', 'at');
  await s.run('log_stack', { stackId: st.id, at: '2026-12-15T01:33:00+05:30' });
  const stacked = s.db.all('food_entries').filter((r) => r.stack_id === st.id);
  assert.deepEqual(stacked.map((r) => [r.day, r.utc_offset_min]), [['2026-12-15', 330]]);
  // A check-in's day is the local date of when it was answered.
  await s.fails('log_sleep_checkin', { rested: 3, quality: 3 }, 'invalid', 'at');
  assert.equal((await s.run('log_sleep_checkin', { rested: 3, quality: 3, at: '2026-12-15T01:34:00+05:30' })).out.day, '2026-12-15');
  // A day's kind needs the offset where the user is; the day ends at that offset.
  await s.fails('set_day_status', { day: '2026-12-15', kind: 'training' }, 'invalid', 'utcOffsetMin', { actor: APP });
  await s.run('set_day_status', { day: '2026-12-15', utcOffsetMin: 330, kind: 'training' }, { actor: APP });
  assert.equal(s.db.all('day_statuses')[0]!.utc_offset_min, 330);
  await s.fails('get_nutrition_plan', {}, 'invalid', 'day');
});

test('entries: versions, stale, undo', async () => {
  const s = store();
  const [e] = (await s.run('log_food', { items: [{ foodId: 'f-dal', amount: 100 }], at: AT })).out.entries;
  await s.fails('update_food_entry', { entryId: e.id, amount: 200 }, 'invalid', 'version');
  const upd = await s.run('update_food_entry', { entryId: e.id, version: e.version, amount: 200 });
  await s.fails('update_food_entry', { entryId: e.id, version: e.version, amount: 300 }, 'stale', 'version');
  await s.run('undo_change', { changeId: upd.changeId });
  const [row] = s.db.all('food_entries');
  assert.equal(row!.quantity, 100);
  await s.fails('update_food_entry', { entryId: e.id, version: e.version, portionId: ROTI_PORTION }, 'invalid');
});

test('own foods: recipes are computed, edits make revisions, past entries keep theirs until applied', async () => {
  const s = store();
  await s.fails('create_food', { kind: 'recipe', name: 'Dal tadka', ingredients: [{ foodId: 'f-dal', amount: 300 }], yieldG: 300, values: { energy_j: 1 } }, 'invalid', 'values');
  await s.fails('create_food', { kind: 'recipe', name: 'Dal tadka', ingredients: [{ foodId: 'f-dal', amount: 300 }] }, 'invalid', 'yieldG');
  const rec = (await s.run('create_food', { kind: 'recipe', name: 'Dal tadka', ingredients: [{ foodId: 'f-dal', amount: 300 }, { foodId: 'f-roti', amount: 50 }], yieldG: 400 })).out.food;
  const got = (await s.run('get_food', { foodId: rec.id })).out.food;
  assert.equal(got.values.protein_g, ((7 * 3 + 9 * 0.5) * 100) / 400);
  assert.equal(got.values.iron_mg, undefined, 'roti lists no iron: unknown for the recipe');
  const tab = (await s.run('create_food', { kind: 'supplement', name: 'B12 500', basis: { amount: 1, unit: 'unit' }, values: { energy_j: 0, vitamin_b12_ug: 500 } })).out.food;
  const [e] = (await s.run('log_food', { items: [{ foodId: tab.id, amount: 1 }], at: AT })).out.entries;
  const v1 = (await s.run('get_food', { foodId: tab.id })).out.food.version;
  assert.equal((await s.run('update_food', { foodId: tab.id, version: v1, values: { energy_j: 0, vitamin_b12_ug: 1000 } })).out.revision, 2);
  const b12 = async () => (await s.run('get_day', { day: '2026-12-14' })).out.totals.find((t: { nutrient: string }) => t.nutrient === 'vitamin_b12_ug').total;
  assert.equal(await b12(), 500, 'the entry keeps revision 1');
  assert.equal((await s.run('apply_food_to_past', { foodId: tab.id })).out.moved, 1);
  assert.equal(await b12(), 1000);
  assert.ok(e);
  await s.fails('update_food', { foodId: 'f-roti', version: '1', name: 'x' }, 'invalid');
  const v2 = (await s.run('get_food', { foodId: tab.id })).out.food.version;
  await s.run('delete_food', { foodId: tab.id, version: v2 });
  await s.fails('log_food', { items: [{ foodId: tab.id, amount: 1 }], at: AT }, 'not_found');
});

test('a stack is logged when it was taken, also before its own time (a morning tap on an evening stack)', async () => {
  const s = store('2026-12-14T03:00:00.000Z');
  const slots = (await s.run('get_day', { day: '2026-12-14' })).out.mealSlots;
  const night = (await s.run('create_stack', { name: 'Night', items: [{ foodId: 'f-dal', amount: 10 }], mealSlotId: slots[3].id, localTime: '21:00' })).out.stack;
  await s.run('log_stack', { stackId: night.id, at: '2026-12-14T08:30:00+05:30' }, { now: '2026-12-14T03:00:00.000Z' });
  assert.deepEqual(s.db.all('food_entries').filter((r) => r.stack_id === night.id).map((r) => r.at), ['2026-12-14T08:30:00.000+05:30']);
});

test("get_day lists water in the order it was drunk (the phone takes back the newest)", async () => {
  const s = store();
  const times = ['08:20', '08:25', '08:26', '09:00', '09:01', '09:02'];
  for (const [i, hm] of times.entries()) await s.run('log_water', { volumeM3: 0.0001 * (i + 1), at: `2026-12-14T${hm}:00+05:30` });
  const water = (await s.run('get_day', { day: '2026-12-14' })).out.water as { at: string }[];
  assert.deepEqual(water.map((w) => w.at.slice(11, 16)), times);
});

test('stacks log once a day with name-based ids; saved meals; copy a day', async () => {
  const s = store();
  await s.run('log_food', { items: [{ foodId: 'f-dal', amount: 100 }], at: AT });
  const slots = (await s.run('get_day', { day: '2026-12-14' })).out.mealSlots;
  const st = (await s.run('create_stack', { name: 'Morning', items: [{ foodId: 'f-roti', amount: 40 }, { foodId: 'f-dal', amount: 50 }], mealSlotId: slots[0].id, localTime: '07:30' })).out.stack;
  const a = (await s.run('log_stack', { stackId: st.id, at: AT })).out;
  assert.equal(a.added, 2);
  const b = (await s.run('log_stack', { stackId: st.id, at: '2026-12-14T21:00:00+05:30' }, { actor: APP })).out;
  assert.equal(b.added, 0);
  assert.deepEqual(b.entries.map((x: { id: string }) => x.id), a.entries.map((x: { id: string }) => x.id));
  const meal = (await s.run('create_saved_meal', { name: 'Usual lunch', items: [{ foodId: 'f-roti', portionId: ROTI_PORTION, quantity: 3 }] })).out.savedMeal;
  assert.equal((await s.run('log_saved_meal', { savedMealId: meal.id, at: '2026-12-14T12:00:00Z' })).out.entries.length, 1);
  const copied = (await s.run('copy_day', { fromDay: '2026-12-14', toDay: '2026-12-13' })).out.entries;
  assert.equal(copied.length, 4);
  await s.fails('copy_day', { fromDay: '2026-12-10', toDay: '2026-12-11' }, 'not_found');
});

test('targets: calculator, guardrail proposals confirmed in the app, minors, fixed days', async () => {
  const s = store();
  await s.fails('calculate_targets', { day: '2026-12-14', phase: 'cut', activityFactor: 1.55 }, 'invalid');
  await s.run('log_weight', { massKg: 80, at: AT });
  const calc = (await s.run('calculate_targets', { day: '2026-12-14', phase: 'cut', activityFactor: 1.55 })).out;
  assert.equal(calc.rateKgPerWeek, -0.4);
  assert.equal(calc.guard.needsConfirmation, false);
  assert.equal(calc.katchMcArdleOffered, false, 'no body-fat reading yet');
  await s.fails('calculate_targets', { day: '2026-12-14', phase: 'cut', activityFactor: 1.55, method: 'katch_mcardle' }, 'invalid', 'method');
  await s.run('log_body_fat', { fraction: 0.2, method: 'scale', at: AT });
  assert.equal((await s.run('calculate_targets', { day: '2026-12-14', phase: 'cut', activityFactor: 1.55 })).out.katchMcArdleOffered, true);
  const t = (kcal: number) => ({ energyJ: kcal * KCAL, proteinG: 160, fatG: 60, carbohydrateG: 200, fibreG: 30 });
  const ok = (await s.run('set_nutrition_plan', { effectiveFrom: '2026-12-14', phase: 'cut', rateKgPerWeek: -0.4, targets: { training: t(2300), rest: t(2100), fasting: t(800) } })).out.plan;
  assert.equal(ok.status, 'active', 'fasting days are not checked against the floor (O7)');
  const low = await s.run('set_nutrition_plan', { effectiveFrom: '2026-12-21', phase: 'cut', rateKgPerWeek: -0.4, targets: { training: t(1400), rest: t(1400), fasting: t(800) } });
  assert.equal(low.out.plan.status, 'proposed');
  assert.ok(low.notices.some((n) => n.code === 'needs_confirmation'));
  const fast = (await s.run('set_nutrition_plan', { effectiveFrom: '2026-12-21', phase: 'cut', rateKgPerWeek: -1.0, targets: { training: t(2000), rest: t(2000), fasting: t(800) } })).out.plan;
  assert.equal(fast.status, 'proposed', 'losing faster than 1% of body weight a week');
  await s.run('confirm_nutrition_plan', { planId: low.out.plan.id }, { actor: APP });
  const plan = (await s.run('get_nutrition_plan', { day: '2026-12-22' })).out;
  assert.equal(plan.current.id, low.out.plan.id);
  assert.equal(plan.current.guard.confirmed, true);
  assert.equal(plan.proposed.length, 1);
  // The reads say what each proposal asks the user to confirm: the confirmed floor no longer counts, the loss line does.
  assert.deepEqual(plan.proposed[0].guard.reasons, ['loss_rate']);
  assert.deepEqual(plan.current.guard.reasons, [], 'confirmed');
  await assert.rejects(() => s.run('confirm_nutrition_plan', { planId: fast.id }), 'agents cannot confirm');
  await s.fails('set_nutrition_plan', { effectiveFrom: '2026-12-21', phase: 'cut', rateKgPerWeek: 0.2, targets: { training: t(2000), rest: t(2000), fasting: t(800) } }, 'invalid', 'rateKgPerWeek');
  // Day kind: fixed once the day ends at its offset.
  await s.run('set_day_status', { day: '2026-12-14', utcOffsetMin: 330, kind: 'training' }, { now: '2026-12-14T10:00:00+05:30', actor: APP });
  await s.fails('set_day_status', { day: '2026-12-14', utcOffsetMin: 330, complete: true }, 'conflict', 'day', { now: '2026-12-15T00:00:01+05:30', actor: APP });
  const day = (await s.run('get_day', { day: '2026-12-14' })).out;
  assert.equal(day.kind, 'training');
  assert.equal(day.target.energyJ, 2300 * KCAL);
});

test('age is taken on the local day the figures are for, not the UTC day of the command', async () => {
  // 18th birthday 21 Dec; at 01:30 on 21 Dec in India it is still 20 Dec in UTC.
  const s = store('2026-12-20T20:00:00.000Z', '2008-12-21');
  await s.run('log_weight', { massKg: 80, at: '2026-12-21T01:00:00+05:30' });
  const calc = (await s.run('calculate_targets', { day: '2026-12-21', phase: 'cut', activityFactor: 1.55 })).out;
  // Mifflin–St Jeor, male basis: 10 × 80 kg + 6.25 × 180 cm − 5 × 18 y + 5 = 1,840 kcal; a cut is allowed at 18.
  assert.equal(calc.restingJ, 1840 * KCAL);
  await s.fails('calculate_targets', { day: '2026-12-20', phase: 'cut', activityFactor: 1.55 }, 'invalid', 'phase');
  assert.equal((await s.run('list_sleep', { fromDay: '2026-12-21', toDay: '2026-12-21' })).out.needS, 8 * 3600, 'an adult’s need on the 18th birthday');
  assert.equal((await s.run('list_sleep', { fromDay: '2026-12-20', toDay: '2026-12-20' })).out.needS, 9 * 3600, 'a teenager’s the day before');
});

test('under 18: no cut or loss target', async () => {
  const s = store('2026-12-14T04:00:00.000Z', '2010-01-01');
  await s.run('log_weight', { massKg: 60, at: '2026-12-14T08:00:00+05:30' });
  await s.fails('calculate_targets', { day: '2026-12-14', phase: 'cut', activityFactor: 1.55 }, 'invalid', 'phase');
  const t = { energyJ: 2400 * KCAL, proteinG: 90, fatG: 70, carbohydrateG: 300, fibreG: 30 };
  await s.fails('set_nutrition_plan', { effectiveFrom: '2026-12-14', phase: 'maintain', rateKgPerWeek: -0.2, targets: { training: t, rest: t, fasting: t } }, 'invalid', 'phase');
  // No deficit: a plan is checked against expenditure, which needs an activity factor until there is an estimate.
  const maintain = (kcal: number) => ({ effectiveFrom: '2026-12-14', phase: 'maintain', rateKgPerWeek: 0, targets: { training: { ...t, energyJ: kcal * KCAL }, rest: { ...t, energyJ: kcal * KCAL }, fasting: t } });
  await s.fails('set_nutrition_plan', maintain(2400), 'invalid', 'targets');
  await s.run('update_lifestyle_settings', { activityFactor: 1.2 }, { actor: APP });
  // Starting expenditure: Mifflin–St Jeor (male, 60 kg, 180 cm, 16 years) 1,650 kcal × 1.2 = 1,980 kcal.
  await s.fails('set_nutrition_plan', maintain(1900), 'invalid', 'targets');
  await s.fails('set_nutrition_plan', { ...maintain(2400), phase: 'gain', rateKgPerWeek: 0.1, targets: { ...maintain(2400).targets, rest: { ...t, energyJ: 1900 * KCAL } } }, 'invalid', 'targets');
  assert.equal((await s.run('set_nutrition_plan', maintain(2000))).out.plan.status, 'active');
  assert.equal((await s.run('set_nutrition_plan', { effectiveFrom: '2026-12-15', phase: 'gain', rateKgPerWeek: 0.1, targets: { training: t, rest: t, fasting: t } })).out.plan.status, 'active');
});

test('the guardrail carries a confirmation forward: within the confirmed range is active, further needs a new one', async () => {
  const s = store();
  await s.run('log_weight', { massKg: 80, at: AT });
  const t = (kcal: number) => ({ energyJ: kcal * KCAL, proteinG: 160, fatG: 50, carbohydrateG: 150, fibreG: 25 });
  const plan = (from: string, kcal: number, rate = -0.4) => ({ effectiveFrom: from, phase: 'cut', rateKgPerWeek: rate, targets: { training: t(kcal), rest: t(kcal), fasting: t(800) } });
  const low = (await s.run('set_nutrition_plan', plan('2026-12-21', 1400))).out.plan;
  assert.equal(low.status, 'proposed');
  await s.run('confirm_nutrition_plan', { planId: low.id }, { actor: APP });
  await s.fails('confirm_nutrition_plan', { planId: low.id }, 'conflict', 'planId', { actor: APP });
  // A later plan inside what the user confirmed (energy at or above 1,400 kcal, loss no faster) needs no new confirmation.
  const within = await s.run('set_nutrition_plan', plan('2026-12-28', 1450));
  assert.equal(within.out.plan.status, 'active');
  assert.ok(!within.notices.some((n) => n.code === 'needs_confirmation'));
  // Replacing the confirmed plan on its own day within its range keeps it active and keeps its confirmation.
  assert.equal((await s.run('set_nutrition_plan', plan('2026-12-21', 1420))).out.plan.status, 'active');
  assert.equal(s.db.all('nutrition_plans').find((r) => r.id === low.id)!.confirmed_energy_floor_j, 1400 * KCAL);
  // Further past the line than confirmed: proposed again, and confirming it confirms the new range.
  const further = (await s.run('set_nutrition_plan', plan('2027-01-04', 1300))).out.plan;
  assert.equal(further.status, 'proposed');
  const faster = (await s.run('set_nutrition_plan', plan('2027-01-04', 1450, -1.0))).out.plan;
  assert.equal(faster.status, 'proposed', 'losing faster than confirmed');
  await s.run('confirm_nutrition_plan', { planId: further.id }, { actor: APP });
  assert.equal((await s.run('set_nutrition_plan', plan('2027-01-11', 1300))).out.plan.status, 'active');
});

test('water by volume or glasses; nutrition summary and expenditure needs', async () => {
  const s = store();
  await s.run('log_water', { glasses: 2, at: AT });
  await s.fails('log_water', { volumeM3: 0.001, glasses: 1, at: AT }, 'invalid');
  await s.fails('log_water', { bottles: 1, at: AT }, 'invalid', 'bottles');
  const day = (await s.run('get_day', { day: '2026-12-14' })).out;
  assert.equal(day.waterM3, 0.0005);
  const sum = (await s.run('get_nutrition_summary', { fromDay: '2026-12-08', toDay: '2026-12-14' })).out;
  assert.equal(sum.days.length, 7);
  assert.equal(sum.expenditure.notYet, true);
  await s.fails('get_nutrition_summary', { fromDay: '2026-01-01', toDay: '2026-12-14' }, 'invalid', 'toDay');
});

test("a day's kind is one rule: get_nutrition_summary and get_day agree on a day with no stored status", async () => {
  const s = store();
  await s.run('update_lifestyle_settings', { workoutMakesTrainingDay: true }, { actor: APP });
  // A finished workout on the 13th, no day status stored: the day starts as a training day.
  const id = randomUUID();
  s.db.table('workouts').set(JSON.stringify([OWNER, id]), { owner_id: OWNER, id, day: '2026-12-13', started_at: '2026-12-13T06:00:00.000Z', ended_at: '2026-12-13T07:00:00.000Z', utc_offset_min: 330 });
  const day = (await s.run('get_day', { day: '2026-12-13' })).out;
  assert.equal(day.kind, 'training');
  // Its times are at the workout's own offset, as the day's entries are (the Food day's timeline compares local times).
  assert.deepEqual(day.workouts.map((w: { startedAt: string; endedAt: string }) => [w.startedAt, w.endedAt]), [['2026-12-13T11:30:00.000+05:30', '2026-12-13T12:30:00.000+05:30']]);
  const sum = (await s.run('get_nutrition_summary', { fromDay: '2026-12-12', toDay: '2026-12-13' })).out;
  assert.deepEqual(sum.days.map((d: { day: string; kind: string }) => [d.day, d.kind]), [['2026-12-12', 'rest'], ['2026-12-13', 'training']]);
});

test('body: body fat with method, measurement shapes, list_body trend and rate', async () => {
  const s = store('2026-12-14T04:00:00.000Z');
  for (let i = 0; i < 10; i++) await s.run('log_weight', { massKg: 80 - i * 0.1, at: new Date(Date.parse('2026-12-01T07:00:00+05:30') + i * 86_400_000).toISOString() });
  await s.run('log_body_fat', { fraction: 0.18, method: 'dexa', at: '2026-12-14T08:00:00+05:30' });
  await s.fails('log_body_fat', { fraction: 0.9, method: 'dexa', at: '2026-12-14T08:00:00+05:30' }, 'invalid');
  await s.fails('log_measurements', { readings: [{ kind: 'thigh', value: 0.6 }], at: '2026-12-14T08:00:00+05:30' }, 'invalid', 'side');
  await s.fails('log_measurements', { readings: [{ kind: 'neck', side: 'left', value: 0.4 }], at: '2026-12-14T08:00:00+05:30' }, 'invalid', 'side');
  await s.run('log_measurements', { readings: [{ kind: 'neck', value: 0.38 }, { kind: 'waist_navel', value: 0.86 }, { kind: 'upper_arm', side: 'left', pose: 'flexed', value: 0.38 }], at: '2026-12-14T08:00:00+05:30' });
  const b = (await s.run('list_body', { fromDay: '2026-12-01', toDay: '2026-12-14' })).out;
  assert.equal(b.weighIns.length, 10);
  assert.ok(Math.abs(b.rate.kgPerWeek + 0.7) < 1e-9);
  assert.equal(b.bodyFat[0].method, 'dexa');
  assert.equal(b.measurements.length, 3);
  assert.ok(b.navyEstimate.fraction > 0.05 && b.navyEstimate.fraction < 0.4);
  assert.ok(!('photos' in b));
});

test("a day's weight trend is the same whichever range is asked for", async () => {
  const s = store('2026-12-14T04:00:00.000Z');
  // Losing fast for five months, so a shorter lead would show.
  for (let i = 0; i < 150; i += 5) await s.run('log_weight', { massKg: 110 - i * 0.2, at: new Date(Date.parse('2026-07-16T07:00:00+05:30') + i * 86_400_000).toISOString() });
  const trendOf = async (fromDay: string) => (await s.run('list_body', { fromDay, toDay: '2026-12-14' })).out.trend as { day: string; trendKg: number }[];
  const [month, season] = [await trendOf('2026-11-17'), await trendOf('2026-09-22')];
  assert.ok(month.length < season.length);
  for (const p of month) assert.ok(Math.abs(p.trendKg - season.find((x) => x.day === p.day)!.trendKg) < 1e-3, p.day);
});

test('the change over a range is between its own weigh-ins, and null with one', async () => {
  const s = store('2026-12-20T04:00:00.000Z');
  for (const [day, massKg] of [['2026-09-05', 90], ['2026-12-10', 82]] as const) await s.run('log_weight', { massKg, at: `${day}T07:00:00+05:30` });
  const change = async () => (await s.run('list_body', { fromDay: '2026-11-23', toDay: '2026-12-20' })).out.trendChangeKg as number | null;
  assert.equal(await change(), null);
  await s.run('log_weight', { massKg: 83, at: '2026-12-11T07:00:00+05:30' });
  assert.ok((await change())! > 0, 'up since the 10th, whatever September was');
});

test('weight, height and tape are one thing: logged, read, fixed, deleted and undone the same way', async () => {
  const s = store('2026-12-14T04:00:00.000Z');
  const at = '2026-12-14T08:00:00+05:30';
  await s.run('withdraw_consent', { purpose: 'health_data' }, { actor: APP });
  // Weight and height need no health-data consent, as workouts and targets use them; one tape reading among them does.
  await s.fails('log_measurements', { readings: [{ kind: 'height', value: 1.79 }, { kind: 'neck', value: 0.38 }], at }, 'forbidden');
  assert.equal(s.db.all('body_measurements').length, 1, 'nothing of a refused round is kept');
  const round = (await s.run('log_measurements', { readings: [{ kind: 'height', value: 1.79 }, { kind: 'weight', value: 81 }], at })).out.readings;
  // An agent sends the version it read.
  const ref = (i: number) => ({ readingId: round[i].id, version: String(s.db.all('body_measurements').find((m) => m.id === round[i].id)!.version) });
  const me = async () => {
    const p = (await s.run('get_profile', {})).out;
    return [p.statureM, p.bodyMassKg];
  };
  assert.deepEqual(await me(), [1.79, 81], 'the latest of each is the profile’s');
  const b = (await s.run('list_body', { fromDay: '2026-12-01', toDay: '2026-12-14' })).out;
  assert.deepEqual([b.weighIns.map((w: { massKg: number }) => w.massKg), b.measurements.map((m: { kind: string; value: number }) => [m.kind, m.value])], [[81], [['height', 1.79]]]);
  // Each kind keeps its own range, when it is fixed as when it is logged.
  await s.fails('log_measurements', { readings: [{ kind: 'height', value: 81 }], at }, 'invalid', 'value');
  await s.fails('update_measurement', { ...ref(0), value: 81 }, 'invalid', 'value');
  await s.run('update_measurement', { ...ref(0), value: 1.78 });
  await s.run('update_measurement', { ...ref(1), value: 82 });
  assert.deepEqual(await me(), [1.78, 82]);
  const gone = await s.run('delete_measurement', { ...ref(0) });
  assert.deepEqual(await me(), [1.8, 82], 'the one before it counts again');
  await s.run('undo_change', { changeId: gone.changeId });
  assert.deepEqual(await me(), [1.78, 82]);
});

test('undoing a deleted tape reading needs the health-data consent; a deleted weight or height does not', async () => {
  const s = store();
  const round = (await s.run('log_measurements', { readings: [{ kind: 'neck', value: 0.38 }, { kind: 'height', value: 1.79 }], at: AT })).out.readings;
  const ref = (i: number) => ({ readingId: round[i].id, version: round[i].version });
  const neck = await s.run('delete_measurement', { ...ref(0) });
  const height = await s.run('delete_measurement', { ...ref(1) });
  await s.run('withdraw_consent', { purpose: 'health_data' }, { actor: APP });
  await s.fails('undo_change', { changeId: neck.changeId }, 'forbidden');
  await s.run('undo_change', { changeId: height.changeId });
  assert.deepEqual(s.db.all('body_measurements').map((m) => [m.kind_id, m.value]).sort(), [['height', 1.79], ['height', 1.8]]);
});

test('sleep: manual nights, main sleep and naps, check-ins, metrics', async () => {
  const s = store('2026-12-14T04:00:00.000Z');
  const night = (await s.run('log_sleep', { startAt: '2026-12-13T23:30:00+05:30', endAt: '2026-12-14T07:00:00+05:30', awakeS: 1200 })).out.sleep;
  assert.equal(night.day, '2026-12-14');
  assert.equal(night.isMain, true);
  const nap = (await s.run('log_sleep', { startAt: '2026-12-14T08:00:00+05:30', endAt: '2026-12-14T08:30:00+05:30' })).out.sleep;
  assert.equal(nap.isMain, false);
  await s.fails('log_sleep', { startAt: '2026-12-14T08:00:00+05:30', endAt: '2026-12-14T07:00:00+05:30' }, 'invalid', 'endAt');
  await s.fails('log_sleep', { startAt: '2026-12-13T08:00:00+05:30', endAt: '2026-12-14T09:00:00+05:30' }, 'invalid', 'endAt');
  await s.run('log_sleep_checkin', { rested: 4, quality: 3, tags: ['stress'], at: '2026-12-14T08:40:00+05:30' });
  await s.run('log_sleep_checkin', { rested: 5, quality: 4, at: '2026-12-14T08:45:00+05:30' });
  const l = (await s.run('list_sleep', { fromDay: '2026-12-14', toDay: '2026-12-14' })).out;
  assert.equal(l.days[0].totalSleepS, 7.5 * 3600 - 1200 + 1800);
  const main = l.nights.find((n: { isMain: boolean }) => n.isMain);
  assert.equal(main.metrics.totalSleepS, 7.5 * 3600 - 1200);
  assert.equal(main.checkin.rested, 5);
  assert.equal(l.needS, 8 * 3600);
  // Marking the nap as main moves the mark; deleting it gives the night back.
  const v = l.nights.find((n: { id: string }) => n.id === nap.id).version;
  await s.run('update_sleep', { sleepId: nap.id, version: v, main: true });
  assert.equal(s.db.all('sleep_sessions').find((r) => r.id === nap.id)!.is_main, true);
  assert.equal(s.db.all('sleep_sessions').find((r) => r.id === night.id)!.is_main, false);
  const v2 = String(s.db.all('sleep_sessions').find((r) => r.id === nap.id)!.version);
  await s.run('delete_sleep', { sleepId: nap.id, version: v2 });
  assert.equal(s.db.all('sleep_sessions').find((r) => r.id === night.id)!.is_main, true);
});

test('app-only lifestyle commands: settings, meal slots, cycle markers, photo records', async () => {
  const s = store();
  await s.run('update_lifestyle_settings', { calcBasis: 'female', workDays: [5, 1, 1], hideNumbers: true }, { actor: APP });
  const st = s.db.all('lifestyle_settings')[0]!;
  assert.equal(st.hide_numbers, true);
  assert.deepEqual(s.db.all('work_days').map((w) => w.weekday).sort(), [1, 5]);
  const slots = (await s.run('update_meal_slots', { slots: [{ name: 'Sehri', usualTime: '04:00' }, { name: 'Iftar', usualTime: '18:30' }] }, { actor: APP })).out.slots;
  assert.equal(slots.length, 2);
  await s.run('log_cycle_marker', { day: '2026-12-10', flow: 'medium' }, { actor: APP });
  await s.run('log_cycle_marker', { day: '2026-12-10', flow: 'light' }, { actor: APP });
  assert.equal(s.db.all('cycle_markers').length, 1);
  const photoId = randomUUID();
  await s.run('set_photo_key', { keyId: 'k1' }, { actor: APP });
  await s.run('record_body_photo', { photoId, at: '2026-12-14T08:00:00+05:30', pose: 'front', width: 1200, height: 1600, keyId: 'k1' }, { actor: APP });
  assert.equal(s.db.all('body_photos')[0]!.storage_path, `${OWNER}/${photoId}.jpg`);
  await s.run('delete_body_photo', { photoId }, { actor: APP });
  assert.equal(s.db.all('body_photos').length, 0);
});

test('the photo key is named once: a second phone’s own key is refused, and so is a photo sealed with a key the account doesn’t name', async () => {
  const s = store();
  const photo = (keyId: string) => s.run('record_body_photo', { photoId: randomUUID(), at: '2026-12-14T08:00:00+05:30', pose: 'front', width: 1200, height: 1600, keyId }, { actor: APP });
  await assert.rejects(() => photo('k1'), (e: unknown) => e instanceof CommandError && e.code === 'invalid', 'no key named yet');
  await s.run('set_photo_key', { keyId: 'k1' }, { actor: APP });
  await s.run('set_photo_key', { keyId: 'k1' }, { actor: APP });
  assert.equal(s.db.all('photo_keys').length, 1, 'the same key again is nothing');
  await assert.rejects(() => s.run('set_photo_key', { keyId: 'k2' }, { actor: APP }), (e: unknown) => e instanceof CommandError && e.code === 'conflict');
  await assert.rejects(() => photo('k2'), (e: unknown) => e instanceof CommandError && e.code === 'invalid');
  await photo('k1');
  assert.equal(s.db.all('body_photos').length, 1);
  assert.equal(SCOPE_OF_TABLE.photo_keys, null);
});

test('get_nutrition_summary: nutrient coverage over complete days and, asked for, the expenditure at each week’s end', async () => {
  const s = store('2026-12-14T16:00:00.000Z');
  await s.run('log_food', { at: AT, items: [{ foodId: 'f-dal', amount: 200 }, { quick: { label: 'Chai', values: { energy_j: 300_000 } } }] });
  await s.run('set_day_status', { day: '2026-12-14', utcOffsetMin: 330, complete: true }, { actor: APP });
  const r = (await s.run('get_nutrition_summary', { fromDay: '2026-12-01', toDay: '2026-12-14', weekly: true })).out;
  const iron = r.nutrients.find((n: { nutrient: string }) => n.nutrient === 'iron_mg');
  assert.deepEqual([iron.meanTotal, iron.reference, iron.missingShare], [4, 19, 0.5], 'dal has iron, the chai has no value for it');
  assert.deepEqual(r.weeks.map((w: { toDay: string }) => w.toDay), ['2026-12-07', '2026-12-14']);
  assert.equal(r.weeks[1].expenditureJ, null, 'not enough data yet');
  assert.equal((await s.run('get_nutrition_summary', { fromDay: '2026-12-01', toDay: '2026-12-14' })).out.weeks, null);
});

test('get_workout_fuel: the night before, food in the 4 h before and 2 h after, the body weight the workout uses', async () => {
  const s = store('2026-12-14T16:00:00.000Z');
  await s.run('log_sleep', { startAt: '2026-12-13T23:30:00+05:30', endAt: '2026-12-14T06:30:00+05:30' });
  await s.run('log_weight', { massKg: 80, at: '2026-12-14T07:00:00+05:30', method: 'manual', note: '' });
  await s.run('log_weight', { massKg: 81, at: '2026-12-14T20:00:00+05:30', method: 'manual', note: '' });
  await s.run('log_food', { at: '2026-12-14T10:00:00+05:30', items: [{ foodId: 'f-roti', amount: 40 }] });
  await s.run('log_food', { at: '2026-12-14T15:00:00+05:30', items: [{ foodId: 'f-dal', amount: 200 }, { quick: { label: 'Chai', values: { energy_j: 300_000 } } }] });
  await s.run('log_food', { at: '2026-12-14T19:30:00+05:30', items: [{ foodId: 'f-roti', amount: 80 }] });
  const startedAt = '2026-12-14T18:00:00+05:30';
  const r = (await s.run('get_workout_fuel', { startedAt, endedAt: '2026-12-14T19:00:00+05:30' })).out;
  assert.equal(r.night.day, '2026-12-14');
  assert.equal(r.night.totalSleepS, 7 * 3600);
  assert.equal(r.night.hrvMs, null);
  assert.equal(r.night.hrvVsNormal, null);
  assert.deepEqual([r.before.entries, r.before.energyJ, r.before.proteinG, r.before.carbohydrateG], [2, 960_000 + 300_000, 14, 32], 'the 10:00 roti is outside the 4 h');
  assert.deepEqual(r.before.missing, { energyJ: 0, proteinG: 1, carbohydrateG: 1 }, 'the chai has energy only');
  assert.deepEqual([r.after.entries, r.after.energyJ], [1, 960_000], '80 g of roti at 1.2 MJ per 100 g');
  assert.equal(r.bodyMassKg, 80, 'the weigh-in at or before the start, not the later one');
  const running = (await s.run('get_workout_fuel', { startedAt, endedAt: null })).out;
  assert.equal(running.after, null);
  assert.equal(running.before.entries, 2);
  await s.fails('get_workout_fuel', { startedAt, endedAt: '2026-12-14T17:00:00+05:30' }, 'invalid', 'endedAt');
  const empty = (await s.run('get_workout_fuel', { startedAt: '2026-12-10T18:00:00+05:30', endedAt: null })).out;
  assert.deepEqual([empty.night, empty.before.entries, empty.bodyMassKg], [null, 0, null]);
});

test('health-data consent (DPDP): withdrawn, no lifestyle write from the app or an agent; deleting, reading, weigh-ins and settings go on; agreeing again opens it', async () => {
  const s = store();
  const entry = (await s.run('log_food', { at: AT, items: [{ foodId: 'f-roti', amount: 40 }] })).out.entries[0];
  await s.run('withdraw_consent', { purpose: 'health_data' }, { actor: APP });
  await s.fails('log_food', { at: AT, items: [{ foodId: 'f-roti', amount: 40 }] }, 'forbidden');
  await s.fails('log_sleep', { startAt: '2026-12-13T23:30:00+05:30', endAt: '2026-12-14T06:30:00+05:30' }, 'forbidden', undefined, { actor: APP });
  await s.fails('log_measurements', { readings: [{ kind: 'neck', value: 0.39 }], at: AT, note: '' }, 'forbidden');
  await s.run('log_weight', { massKg: 80, at: AT, method: 'manual', note: '' });
  await s.run('update_lifestyle_settings', { stepTarget: 9000 }, { actor: APP });
  await s.run('get_day', { day: '2026-12-14' });
  await s.run('delete_food_entry', { entryId: entry.id, version: entry.version });
  for (const name of HEALTH_DATA_WRITES) assert.ok(commandByName(name), name);
  await s.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version }, { actor: APP });
  await s.run('log_food', { at: AT, items: [{ foodId: 'f-roti', amount: 40 }] });
});

test('undo_change needs the health-data consent to bring food, body or sleep rows back, not to take them away', async () => {
  for (const t of HEALTH_DATA_TABLES) assert.ok(t in SCOPE_OF_TABLE, t);
  const s = store();
  const logged = await s.run('log_food', { at: AT, items: [{ foodId: 'f-roti', amount: 40 }] });
  const entry = logged.out.entries[0];
  const deleted = await s.run('delete_food_entry', { entryId: entry.id, version: entry.version });
  await s.run('withdraw_consent', { purpose: 'health_data' }, { actor: APP });
  // Undoing the delete would record the entry again.
  await s.fails('undo_change', { changeId: deleted.changeId }, 'forbidden', undefined, { actor: APP });
  await s.fails('undo_change', { changeId: deleted.changeId }, 'forbidden');
  assert.equal([...s.db.table('food_entries').values()].length, 0);
  // Weigh-ins are not health-data writes (O-13): their undo goes on.
  const weighed = await s.run('log_weight', { massKg: 80, at: AT, method: 'manual', note: '' });
  await s.run('undo_change', { changeId: weighed.changeId });
  await s.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version }, { actor: APP });
  await s.run('undo_change', { changeId: deleted.changeId });
  assert.equal([...s.db.table('food_entries').values()].length, 1);
});

test('undo_change of a log after the consent is withdrawn deletes the rows (erasing needs no consent)', async () => {
  const s = store();
  const logged = await s.run('log_food', { at: AT, items: [{ foodId: 'f-roti', amount: 40 }] });
  await s.run('withdraw_consent', { purpose: 'health_data' }, { actor: APP });
  await s.run('undo_change', { changeId: logged.changeId });
  assert.equal([...s.db.table('food_entries').values()].length, 0);
});
