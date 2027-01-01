// The diet screens' logic on a phone's engine over the food pack: the empty-box lists of Log food, the
// multi-add tray and its one Undo, move, copy and delete with Undo, stacks that log themselves, the
// Describe drafts, Open Food Facts and the label reader's rows. Handlers run through the engine
// exactly as on the phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONSENT_NOTICES, parseLabel, type CommandOutput } from '@swole/shared';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { snackbar } from '../../ui/snackbar/snackbar';
import { notices } from '../../ui/notice/notices';
import { logStack, savePlan, takeBackWater, undoable } from './actions';
import { autoLogStacks } from './autoStacks';
import { endLifestyleSession } from '../lifestyle/session';
import { lifestyleDay, pickDay } from './days';
import { tray as trayStore } from './tray';
import { amountFor, draftsFor, describeOffered, readyDrafts } from './describe';
import { copyEntries, deleteEntries, moveEntry } from './entryActions';
import { labelToDraft } from './foodDraft';
import { labelRows } from './labelRows';
import { foodBriefs, frequentForSlot, myFoods, ownFoodByBarcode, recentFoods, supplements } from './lists';
import { lookupBarcode, offToDraft } from './openFoodFacts';
import { guardReasons, listedText, rateText } from './format';
import { localeRegion, regionOrder, findFoods } from './search';
import { trayCommands, logTray, type TrayItem } from './tray';

const NOW = new Date('2026-12-19T16:00:00.000Z');
const DAY = '2026-12-19';
const ANDROID = { version: '1.0', platform: 'android' as const };
const at = (hm: string, day = DAY) => `${day}T${hm}:00.000+05:30`;

async function dayOf(engine: ReturnType<typeof lifestyleEngine>['engine'], day = DAY) {
  return (await engine.query('get_day', { day })).output as CommandOutput<'get_day'>;
}

test('Recent lists each food once, newest first, with the portion it was last logged with', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_food', { at: at('08:10'), items: [{ foodId: 'f-in-roti', amount: 40 }] });
  await engine.run('log_food', { at: at('13:05'), items: [{ foodId: 'f-in-roti', amount: 80 }, { foodId: 'f-in-dal-tadka', amount: 150 }] });
  const r = recentFoods(engine.sql, engine.owner);
  assert.deepEqual(r.map((x) => x.id).sort(), ['f-in-dal-tadka', 'f-in-roti']);
  assert.equal(r.find((x) => x.id === 'f-in-roti')!.last.quantity, 80, 'the last use');
  const slot = (await dayOf(engine)).entries[1]!.mealSlotId;
  const f = frequentForSlot(engine.sql, engine.owner, slot, DAY);
  assert.ok(f.some((x) => x.id === 'f-in-roti'));
  assert.ok(supplements(engine.sql, engine.owner).length > 0, 'the catalogue supplements');
  assert.equal(myFoods(engine.sql, engine.owner).length, 0);
  await engine.run('create_food', { kind: 'food', name: 'Mum’s ladoo', values: { energy_j: 1.8e6 }, barcode: '8901234567890' });
  assert.equal(myFoods(engine.sql, engine.owner)[0]!.name, 'Mum’s ladoo');
  assert.ok(ownFoodByBarcode(engine.sql, engine.owner, '8901234567890'));
  assert.equal(foodBriefs(engine.sql, engine.owner, ['f-in-roti', 'f-gone']).length, 1, 'a food that is gone is left out');
});

test('a food last logged by a portion that is not its first re-logs by that portion', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const cup = engine.sql.getFirstSync<{ id: string }>("SELECT id FROM cat.food_portions WHERE food_id = 'f-bls-c650000' AND label = 'Cup'")!.id;
  await engine.run('log_food', { at: at('08:10'), items: [{ foodId: 'f-bls-c650000', portionId: cup, quantity: 2 }] });
  const r = recentFoods(engine.sql, engine.owner).find((x) => x.id === 'f-bls-c650000')!;
  assert.notEqual(r.portion?.id, cup, 'the cup is not the first portion');
  assert.deepEqual(r.last, { quantity: 2, portion: { label: 'Cup', basisAmount: 240 }, portionId: cup });
});

test('the tray logs each way of finding as its own command, as one change that one Undo takes back', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const slot = (await dayOf(engine)).mealSlots[1]!.id;
  const item = (foodId: string, origin: TrayItem['origin']): TrayItem => ({ key: foodId, foodId, name: foodId, amount: 100, portionId: null, quantity: null, text: '100 g', energyJ: null, proteinG: null, origin });
  const items = [item('f-in-roti', 'search'), item('f-in-dal-tadka', 'recent'), item('f-in-curd-rice', 'search')];
  const cmds = trayCommands(items, at('13:00'), slot);
  assert.equal(cmds.length, 2);
  assert.equal((cmds[0]!.input as { items: unknown[] }).items.length, 2);
  const rs = await logTray(engine, items, at('13:00'), slot);
  assert.equal((await dayOf(engine)).entries.length, 3);
  await engine.undo(rs.find((r) => r.changeId)!.changeId!);
  assert.equal((await dayOf(engine)).entries.length, 0, 'one Undo takes them all back');
});

test('move, copy and delete each offer Undo that puts the day back', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_food', { at: at('08:10'), items: [{ foodId: 'f-in-roti', amount: 40 }, { foodId: 'f-in-dal-tadka', amount: 150 }] });
  const day = await dayOf(engine);
  const [roti, dal] = day.entries;
  const dinner = day.mealSlots.find((s) => s.name === 'Dinner')!;
  await moveEntry(engine, roti!, { day: DAY, mealSlotId: dinner.id }, 'Dinner');
  assert.equal((await dayOf(engine)).entries.find((e) => e.id === roti!.id)!.mealSlotId, dinner.id);
  await snackbar.getState().snack!.undo();
  assert.equal((await dayOf(engine)).entries.find((e) => e.id === roti!.id)!.mealSlotId, roti!.mealSlotId, 'Undo moves it back');
  await moveEntry(engine, dal!, { day: '2026-12-18', mealSlotId: dinner.id }, 'yesterday');
  assert.equal((await dayOf(engine, '2026-12-18')).entries.length, 1, 'moved to another day, same local time');
  assert.equal((await dayOf(engine, '2026-12-18')).entries[0]!.at.slice(11, 16), '08:10');
  await copyEntries(engine, [roti!], { day: '2026-12-17', mealSlotId: dinner.id }, 'Thursday');
  assert.equal((await dayOf(engine, '2026-12-17')).entries[0]!.origin, 'copy');
  await deleteEntries(engine, (await dayOf(engine)).entries, 'breakfast');
  assert.equal((await dayOf(engine)).entries.length, 0);
  await snackbar.getState().snack!.undo();
  assert.equal((await dayOf(engine)).entries.length, 1, 'Undo of the bulk delete');
});

test('an Undo refused because the rows changed since says why, and throws nothing', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  notices.clear();
  const out = (await undoable(engine, 'log_food', { at: at('08:10'), items: [{ foodId: 'f-in-roti', amount: 40 }] }, 'Logged roti')) as CommandOutput<'log_food'>;
  const e = out.entries[0]!;
  await engine.run('update_food_entry', { entryId: e.id, version: e.version, amount: 80 }); // an agent's edit, say
  const undo = snackbar.getState().snack!.undo;
  assert.equal(await undo(), null);
  assert.equal(notices.getState().queue[0]?.body, 'It was changed somewhere else in the meantime. Open it again to see how it is now.');
  assert.equal((await dayOf(engine)).entries.length, 1, 'the edit stays');
});

test('taking back water takes back the newest entry and names how much it was', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_water', { volumeM3: 0.0005, at: at('08:20') });
  await engine.run('log_water', { volumeM3: 0.00025, at: at('08:26') });
  await engine.run('log_water', { volumeM3: 0.001, at: at('08:25') });
  for (let i = 0; i < 4; i++) await engine.run('log_water', { volumeM3: 0.0005, at: at(`07:0${i}`) });
  await takeBackWater(engine, (await dayOf(engine)).water, { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' });
  assert.equal(snackbar.getState().snack?.message, 'Took back 250 mL of water');
  assert.ok(!(await dayOf(engine)).water.some((w) => w.at.slice(11, 16) === '08:26'));
});

test('a stack that logs itself does so once a day on this phone, and a deleted entry stays deleted', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const slot = (await dayOf(engine)).mealSlots[0]!.id;
  const supp = supplements(engine.sql, engine.owner)[0]!;
  await engine.run('log_food', { at: at('07:00'), items: [{ foodId: supp.id, amount: 1 }] }); // makes the slots real
  await engine.run('create_stack', { name: 'Morning', items: [{ foodId: supp.id, amount: 1 }], mealSlotId: slot, localTime: '07:30', autoLog: true });
  await engine.run('create_stack', { name: 'By hand', items: [{ foodId: supp.id, amount: 1 }], mealSlotId: slot, localTime: null, autoLog: false });
  assert.equal(await autoLogStacks(engine, DAY), 1);
  const stacked = (await dayOf(engine)).entries.filter((e) => e.origin === 'stack');
  assert.equal(stacked.length, 1);
  await engine.run('delete_food_entry', { entryId: stacked[0]!.id });
  assert.equal(await autoLogStacks(engine, DAY), 0, 'not again today');
  assert.equal((await dayOf(engine)).entries.filter((e) => e.origin === 'stack').length, 0);
  assert.equal(await autoLogStacks(engine, '2026-12-18'), 0, 'only today');
});

test('a stack that logs itself waits for its time and is logged at it', async () => {
  let now = new Date('2026-12-19T06:00:00.000Z');
  const { engine } = lifestyleEngine({ now: () => now });
  const slot = (await dayOf(engine)).mealSlots[0]!.id;
  const supp = supplements(engine.sql, engine.owner)[0]!;
  await engine.run('create_stack', { name: 'Evening', items: [{ foodId: supp.id, amount: 1 }], mealSlotId: slot, localTime: '20:00', autoLog: true });
  assert.equal(await autoLogStacks(engine, DAY), 0, 'not before 20:00');
  now = new Date('2026-12-19T22:00:00.000Z');
  assert.equal(await autoLogStacks(engine, DAY), 1);
  const e = (await dayOf(engine)).entries.find((x) => x.origin === 'stack')!;
  assert.equal(e.at.slice(11, 16), '20:00', 'at the stack’s time, not when the phone got to it');
});

test('a stack tapped before its own time logs at the tap, with an Undo that takes every item back', async () => {
  const now = new Date('2026-12-19T08:30:00.000Z'); // the phone's clock (the test runs at UTC)
  const { engine } = lifestyleEngine({ now: () => now });
  const slot = (await dayOf(engine)).mealSlots[0]!.id;
  const [a, b] = supplements(engine.sql, engine.owner);
  const s = (await engine.run('create_stack', { name: 'Night', items: [{ foodId: a!.id, amount: 1 }, { foodId: b!.id, amount: 1 }], mealSlotId: slot, localTime: '21:00', autoLog: false })).output as { stack: { id: string } };
  const stack = { id: s.stack.id, name: 'Night', localTime: '21:00' };
  snackbar.dismiss();
  await logStack(engine, stack, DAY);
  const logged = (await dayOf(engine)).entries.filter((e) => e.origin === 'stack');
  assert.equal(logged.length, 2);
  assert.equal(logged[0]!.at.slice(11, 16), '08:30', 'when it was taken');
  const snack = snackbar.getState().snack;
  assert.equal(snack?.message, 'Logged Night');
  await snack!.undo();
  assert.equal((await dayOf(engine)).entries.length, 0, 'one Undo takes the whole stack back');
  await logStack(engine, stack, '2026-12-18');
  assert.equal((await dayOf(engine, '2026-12-18')).entries[0]!.at.slice(11, 16), '21:00', 'on a past day, at the stack’s own time');
});

test('without the health-data consent no stack logs itself, and it does once consent is given', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW, consented: false });
  const supp = supplements(engine.sql, engine.owner)[0]!;
  const slot = (await dayOf(engine)).mealSlots[0]!.id;
  await engine.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
  await engine.run('create_stack', { name: 'Morning', items: [{ foodId: supp.id, amount: 1 }], mealSlotId: slot, localTime: null, autoLog: true });
  await engine.run('withdraw_consent', { purpose: 'health_data' });
  assert.equal(await autoLogStacks(engine, DAY), 0);
  await engine.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
  assert.equal(await autoLogStacks(engine, DAY), 1, 'not marked as done while it could not log');
});

test('Describe drafts: each food searched on the phone, with the portion the sentence named', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const drafts = await draftsFor(engine, { items: [{ query: 'roti', amount: 2, unit: 'roti' }, { query: 'chicken curry', amount: 150, unit: 'g' }, { query: 'zzqx', amount: 1, unit: 'piece' }] }, DAY, null);
  assert.equal(drafts.length, 3);
  assert.match(drafts[0]!.matches[drafts[0]!.pick!]!.name.toLowerCase(), /roti|chapati/);
  assert.equal(drafts[0]!.quantity, 2);
  assert.ok(drafts[0]!.portion, 'two rotis by the roti portion');
  assert.equal(drafts[1]!.portion, null);
  assert.equal(drafts[1]!.quantity, 150);
  assert.equal(drafts[2]!.pick, null, 'nothing matched');
  const dal = findFoods(engine, 'dal tadka', DAY, 1)[0]!;
  const a = amountFor(engine, dal, { amount: 1, unit: 'katori' });
  assert.ok(a.portion && /katori/i.test(a.portion.label));
  assert.equal(describeOffered(2 * 1024 ** 3), false, 'below the memory floor');
  assert.equal(describeOffered(null), false);
  assert.equal(describeOffered(6 * 1024 ** 3), true);
});

test('Describe matches by meaning as well as words, through the same meaning source as Log food', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('create_food', { kind: 'food', name: 'Mum’s ladoo', values: { energy_j: 1.8e6 } });
  const ladoo = String(engine.read('foods', { archived_at: null })[0]!.id);
  const asked: string[] = [];
  // A stand-in meaning source: the description (no word of it in any food) is near the user's ladoo.
  const meaning = { nearest: async (q: string) => (asked.push(q), /zzqx/.test(q) ? new Map([[ladoo, 0.8]]) : null) };
  const said = { items: [{ query: 'zzqx vvkw', amount: 1, unit: 'piece' as const }, { query: 'roti', amount: 2, unit: 'roti' as const }] };
  const words = await draftsFor(engine, said, DAY, null);
  assert.equal(words[0]!.pick, null, 'words alone find nothing for it');
  const drafts = await draftsFor(engine, said, DAY, meaning);
  assert.deepEqual(asked, ['zzqx vvkw', 'roti'], 'each item asked by meaning');
  assert.equal(drafts[0]!.matches[drafts[0]!.pick!]!.id, ladoo, 'matched by meaning');
  assert.match(drafts[1]!.matches[drafts[1]!.pick!]!.name.toLowerCase(), /roti|chapati/, 'words still lead where they match');
});

test('Describe keeps the answer when a meaning lookup fails: that item is searched by words alone, as Log food does', async (t) => {
  const { EMBEDDING_MODEL } = await import('@swole/shared');
  const { embedOwnFoods, foodMeaningSource } = await import('../../data/foodMeaning');
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('create_food', { kind: 'food', name: 'Mum’s ladoo', values: { energy_j: 1.8e6 } });
  let down = false;
  const embedder = {
    model: EMBEDDING_MODEL.id,
    embed: async () => {
      if (down) throw new Error('model unloaded');
      return Float32Array.from({ length: EMBEDDING_MODEL.dims }, (_, j) => (j === 0 ? 1 : 0));
    },
  };
  assert.equal(await embedOwnFoods(engine.sql, engine.owner, embedder), 1, 'the index has a vector, so the query is embedded');
  down = true;
  const warn = t.mock.method(console, 'warn', () => {});
  const meaning = foodMeaningSource(engine.sql, engine.owner, () => engine.catalogRev('foods'), embedder);
  const said = { items: [{ query: 'roti', amount: 2, unit: 'roti' as const }] };
  const drafts = await draftsFor(engine, said, DAY, meaning);
  assert.deepEqual(
    drafts.map((d) => d.matches.map((m) => m.id)),
    (await draftsFor(engine, said, DAY, null)).map((d) => d.matches.map((m) => m.id)),
    'the same drafts as words alone',
  );
  assert.ok(drafts[0]!.pick != null);
  assert.equal(warn.mock.callCount(), 1, 'logged, as Log food logs it');
});

test('Describe: grams or millilitres said against a food of another basis start at one portion, to be checked, and stay out of Add all', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const dal = foodBriefs(engine.sql, engine.owner, ['f-in-dal-tadka'])[0]!; // per 100 g, a katori of 150 g
  const ml = amountFor(engine, dal, { amount: 200, unit: 'ml' });
  assert.deepEqual([ml.portion?.label, ml.quantity, ml.check], ['Katori', 1, true], 'not 200 katori (30 kg)');
  const unitFood = supplements(engine.sql, engine.owner).find((f) => f.basisUnit === 'unit')!;
  const g = amountFor(engine, unitFood, { amount: 150, unit: 'g' });
  assert.equal(g.check, true);
  assert.equal((g.portion ? g.quantity * g.portion.basisAmount : g.quantity) <= unitFood.basisAmount * (g.portion ? g.portion.basisAmount : 1), true, 'one portion or the basis amount, never 150 of them');
  const drafts = await draftsFor(engine, { items: [{ query: 'dal tadka', amount: 200, unit: 'ml' }, { query: 'roti', amount: 2, unit: 'roti' }] }, DAY, null);
  assert.deepEqual(readyDrafts(drafts).map((d) => d.key), ['d1'], 'the one to check waits until its amount is set');
  assert.equal(readyDrafts(drafts.map((d) => ({ ...d, check: false }))).length, 2);
});

test('Open Food Facts: a product becomes the user’s own food per 100 g, with its attribution', async () => {
  const d = offToDraft({ product_name: 'Masala oats', brands: 'Saffola, Marico', quantity: '500 g', serving_quantity: '40', nutriments: { 'energy-kj_100g': 1600, 'proteins_100g': 12, 'sodium_100g': 0.8, 'vitamin-b12_100g': 0.0000012 } }, '8901138511265')!;
  assert.equal(d.values.energy_j, 1.6e6);
  assert.equal(d.values.protein_g, 12);
  assert.equal(d.values.sodium_mg, 800);
  assert.ok(Math.abs(d.values.vitamin_b12_ug! - 1.2) < 1e-9);
  assert.equal(d.brand, 'Saffola');
  assert.deepEqual(d.portions, [{ measureId: null, label: 'Serving', basisAmount: 40 }]);
  assert.equal(d.source, 'off');
  assert.equal(offToDraft({ quantity: '1 l', nutriments: { 'energy-kcal_100g': 42 } }, '1')!.basis.unit, 'ml');
  assert.equal(offToDraft({ nutriments: {} }, '1'), null, 'no energy, no food');
  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  assert.equal((await lookupBarcode('123', ANDROID, reply(404, {}))).kind, 'unknown');
  assert.equal((await lookupBarcode('123', ANDROID, reply(200, { status: 0 }))).kind, 'unknown');
  assert.equal((await lookupBarcode('123', ANDROID, (async () => { throw new TypeError('offline'); }) as typeof fetch)).kind, 'offline');
  let agent = '';
  const found = await lookupBarcode('8901138511265', { version: '1.0', platform: 'ios' }, (async (_u: string, init: RequestInit) => {
    agent = (init.headers as Record<string, string>)['User-Agent']!;
    return new Response(JSON.stringify({ status: 1, product: { product_name: 'X', nutriments: { 'energy-kcal_100g': 100 } } }), { status: 200 });
  }) as unknown as typeof fetch);
  assert.equal(found.kind, 'found');
  assert.equal(agent, 'Swole/1.0 (iOS app; food logging)', 'names the app, its version and the platform it runs on, as Open Food Facts asks');
  assert.equal(found.kind === 'found' && found.draft.read.join(), 'energy_j', 'every value it gives is highlighted to check');
});

test('label lines read column by column go back into rows the parser reads', () => {
  const line = (text: string, left: number, top: number) => ({ text, left, top, right: left + 100, bottom: top + 20 });
  const rows = labelRows([line('Energy (kcal)', 0, 100), line('Protein (g)', 0, 130), line('Total Fat (g)', 0, 160), line('Carbohydrate (g)', 0, 190), line('Per 100 g', 200, 70), line('450', 200, 102), line('12.5', 200, 131), line('20', 200, 159), line('55', 200, 192)]);
  assert.equal(rows.split('\n')[1], 'Energy (kcal)  450');
  const draft = labelToDraft(parseLabel(rows), '8901234567890');
  assert.ok(draft.read.includes('energy_j') && draft.read.includes('protein_g'));
  assert.equal(draft.values.protein_g, 12.5);
  assert.equal(draft.barcode, '8901234567890');
});

test('the source order follows the phone’s locale region', () => {
  assert.equal(localeRegion('en-IN'), 'IN');
  assert.equal(localeRegion('hi_IN'), 'IN');
  assert.equal(localeRegion('en'), null);
  assert.equal(regionOrder('IN')[0], 'indian_set');
  assert.equal(regionOrder('GB')[0], 'usda_fdc');
});

test('the tray, the picked day and the Undo snackbar end with the user scope', () => {
  trayStore.add({ foodId: 'own-food-of-account-a', name: 'Ladoo', amount: 40, portionId: null, quantity: null, text: '40 g', energyJ: null, proteinG: null, origin: 'search' });
  pickDay('2026-12-01', NOW);
  snackbar.show({ message: 'Deleted Roti', undo: () => {} });
  endLifestyleSession();
  assert.equal(trayStore.getState().items.length, 0);
  assert.equal(lifestyleDay.getState().picked, null);
  assert.equal(snackbar.getState().snack, null);
});

test('a proposal says what the command asks to confirm, with the rate in the user’s body-weight unit', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_weight', { at: at('07:00'), massKg: 80 });
  const d = (kcal: number) => ({ energyJ: kcal * 4184, proteinG: 150, fatG: 60, carbohydrateG: 200, fibreG: 30, waterM3: null });
  await engine.run('set_nutrition_plan', { effectiveFrom: DAY, phase: 'cut', rateKgPerWeek: -1.0, targets: { training: d(2200), rest: d(2200), fasting: d(800) } });
  const plans = (await engine.query('get_nutrition_plan', { day: DAY })).output as CommandOutput<'get_nutrition_plan'>;
  const p = plans.proposed[0]!;
  const lb = { energy: 'kcal' as const, food: 'g' as const, fluid: 'ml' as const, bodyMass: 'lb' as const };
  assert.deepEqual(guardReasons(p, lb, false), ['It loses 2.2 lb a week, faster than 1% of your body weight (1.8 lb)']);
  assert.deepEqual(guardReasons(p, lb, true), ['The loss rate is faster than 1% of body weight a week']);
  assert.equal(rateText(p.rateKgPerWeek, lb, false), '−2.2 lb a week');
  assert.equal(rateText(p.rateKgPerWeek, lb, true), 'losing weight', 'Hide numbers keeps the direction');
});

test('editing a proposal saves the new plan and deletes the proposal as one change: a refusal leaves neither', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_weight', { at: at('07:00'), massKg: 80 });
  const d = (kcal: number) => ({ energyJ: kcal * 4184, proteinG: 150, fatG: 60, carbohydrateG: 200, fibreG: 30, waterM3: null });
  const input = { effectiveFrom: DAY, phase: 'maintain' as const, rateKgPerWeek: 0, targets: { training: d(2400), rest: d(2200), fasting: d(800) }, pinned: [] };
  const proposal = ((await engine.run('set_nutrition_plan', { ...input, targets: { ...input.targets, rest: d(1000) } })).output as CommandOutput<'set_nutrition_plan'>).plan;
  const plans = async () => (await engine.query('get_nutrition_plan', { day: DAY })).output as CommandOutput<'get_nutrition_plan'>;
  // An agent deleted the proposal meanwhile: the delete is refused, and so is the new plan.
  await engine.run('delete_nutrition_plan', { planId: proposal.id });
  notices.clear();
  assert.equal(await savePlan(engine, input, proposal.id), null);
  assert.equal((await plans()).history.length, 0, 'nothing saved');
  assert.equal(notices.getState().queue[0]?.body, 'It was deleted in the meantime.');
  const again = ((await engine.run('set_nutrition_plan', { ...input, targets: { ...input.targets, rest: d(1000) } })).output as CommandOutput<'set_nutrition_plan'>).plan;
  assert.equal((await savePlan(engine, input, again.id))?.status, 'active');
  const after = await plans();
  assert.deepEqual([after.history.length, after.proposed.length], [1, 0]);
});

test('Report a value hides the listed energy with Hide numbers, and shows other nutrients', () => {
  const food = { current: { basisAmount: 100, basisUnit: 'g' } };
  const u = { energy: 'kcal' as const, food: 'g' as const, fluid: 'ml' as const, bodyMass: 'kg' as const };
  assert.equal(listedText('energy_j', 120 * 4184, food, u, true), 'Listed: ••• per 100 g');
  assert.equal(listedText('energy_j', 120 * 4184, food, u, false), 'Listed: 120 kcal per 100 g');
  assert.equal(listedText('protein_g', 7, food, u, true), 'Listed: 7 g per 100 g');
});
