/// <reference types="node" />
// The diet screens' parts rendered in Node from a real day (get_day on the phone's engine): the Food
// card against a target, above target never red, hide numbers, no glass size; the Food day's totals
// band, kind switch and Complete tick (and a fixed day), meals with their entries and protein, the
// open Nutrients sheet; and an agent's
// edit to an entry showing on its row.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { KCAL } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { opened } from '../../../test/stubs/dialog';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import { FoodCard } from './FoodCard';
import type { FoodDay } from './IntakeChart';
import { rowAmount } from './FoodRow';
import { QuickValues } from './NutrientGroups';
import { KindSwitch, MealSection, TotalsCard, timeline } from './DayParts';
import { EntryMenu, LiveNutrientsSheet, MealMenu } from './menus';
import type { DietUnits } from './format';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-19T16:00:00.000Z');
const DAY = '2026-12-19';
const UNITS: DietUnits = { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' };
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const noop = () => {};

async function aDay(o: { plan?: boolean; quick?: boolean } = {}) {
  const t = lifestyleEngine({ now: () => NOW });
  const { engine } = t;
  await engine.run('log_food', { at: `${DAY}T08:10:00.000+05:30`, items: [{ foodId: 'f-in-roti', amount: 80 }, { foodId: 'f-in-dal-tadka', amount: 150 }] });
  if (o.quick) await engine.run('log_food', { at: `${DAY}T13:00:00.000+05:30`, items: [{ quick: { label: 'Office samosa', values: { energy_j: 250 * KCAL } } }] });
  await engine.run('update_lifestyle_settings', { glassM3: 0.00025 });
  await engine.run('log_water', { at: `${DAY}T09:00:00.000+05:30`, glasses: 2 });
  if (o.plan) {
    const d = { energyJ: 1900 * KCAL, proteinG: 120, fatG: 60, carbohydrateG: 250, fibreG: 30, waterM3: 0.002 };
    await engine.run('log_weight', { at: `${DAY}T07:00:00.000+05:30`, massKg: 75 });
    await engine.run('set_nutrition_plan', { effectiveFrom: DAY, phase: 'maintain', rateKgPerWeek: 0, targets: { training: d, rest: d, fasting: d } });
    await engine.run('log_food', { at: `${DAY}T14:00:00.000+05:30`, items: [{ quick: { label: 'Wedding lunch', values: { energy_j: 2000 * KCAL, protein_g: 40 } } }] });
  }
  const day = (await engine.query('get_day', { day: DAY })).output as FoodDay;
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: (root, id) => (engine.read(root, { id }, [], 1)[0]?.version as number | undefined)?.toString() ?? null });
  return { engine, day };
}

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};

test('Food card: energy and macros against no target, water as an amount, with no bar to fill', async (t) => {
  const { day } = await aDay();
  const r = await render(t, <FoodCard day={day} units={UNITS} hide={false} glassM3={0.00025} bottleM3={null} onOpen={noop} onLog={noop} onWater={noop} onSizes={noop} onGlass={noop} />);
  const s = text(r);
  assert.match(s, /No targets yet/);
  assert.match(s, /Log a glass of water, 250 mL/);
  assert.match(s, /500 mL/i);
  assert.doesNotMatch(s, /above target/);
});

test('Food card: hide numbers hides energy and keeps protein', async (t) => {
  const { day } = await aDay();
  const r = await render(t, <FoodCard day={day} units={UNITS} hide glassM3={null} bottleM3={null} onOpen={noop} onLog={noop} onWater={noop} onSizes={noop} onGlass={noop} />);
  const s = text(r);
  assert.match(s, /Energy hidden/);
  assert.match(s, /Protein/);
});

test('Food card: with no glass yet, the first water is picked by size in place, and is said to be their glass', async (t) => {
  const { day } = await aDay();
  opened.sheets.length = 0;
  let picked = 0;
  const r = await render(t, <FoodCard day={{ ...day, water: [] }} units={UNITS} hide={false} glassM3={null} bottleM3={null} onOpen={noop} onLog={noop} onWater={noop} onSizes={noop} onGlass={(m3) => (picked = m3)} />);
  await act(async () => r.root.findByProps({ label: 'Water', glyph: 'plus' }).props.onPress());
  const sheet = await render(t, <>{opened.sheets.at(-1)!()}</>);
  await act(async () => sheet.root.findAll((n) => n.props.label === '300 mL' && n.props.onPress)[0]!.props.onPress());
  assert.equal(picked, 0.0003);
});

test('a total with unlisted values is a plain number; that some foods list less is said once, and "at least" to a screen reader', async (t) => {
  const { day } = await aDay();
  const some = { ...day, totals: day.totals.map((x) => (x.nutrient === 'protein_g' ? { ...x, total: 4, missing: 1 } : { ...x, missing: 0 })) };
  const s = text(await render(t, <FoodCard day={some} units={UNITS} hide={false} glassM3={null} bottleM3={null} onOpen={noop} onLog={noop} onWater={noop} onSizes={noop} onGlass={noop} />));
  assert.match(s, /"4 g"/);
  assert.match(s, /Protein, at least 4 g/);
  assert.equal(s.match(/Some foods don’t list every nutrient/g)?.length, 1);
  assert.doesNotMatch(s, /\d\+/);
});

test('Food card: past the target reads "above target", in the accent, never the danger tone', async (t) => {
  const { day } = await aDay({ plan: true });
  assert.ok(day.target, 'the plan is in force');
  const taps: string[] = [];
  const r = await render(t, <FoodCard day={day} units={UNITS} hide={false} glassM3={0.00025} bottleM3={0.00075} onOpen={noop} onLog={noop} onWater={(w) => taps.push(w)} onSizes={noop} onGlass={noop} />);
  const s = text(r);
  assert.match(s, /above target/);
  assert.doesNotMatch(s, /"tone":"danger"/);
  assert.match(s, /500 mL|0\.5 L/);
  // A glass, a bottle, and the last one taken back.
  for (const name of [/^Log a glass of water, 250 mL$/, /^Log a bottle of water, 750 mL$/, /^Take back the last water$/]) {
    const b = r.root.findAll((n) => name.test(n.props?.accessibilityLabel ?? '') && typeof n.props?.onPress === 'function')[0]!;
    await act(async () => b.props.onPress());
  }
  assert.deepEqual(taps, ['glass', 'bottle', 'back']);
});

test('Food day: totals band, kind switch and the Complete tick; a fixed day changes nothing', async (t) => {
  const { day } = await aDay();
  const kinds: string[] = [];
  const r = await render(
    t,
    <>
      <TotalsCard day={day} units={UNITS} hide={false} onOpen={noop} />
      <KindSwitch day={day} onKind={(k) => kinds.push(k)} onComplete={noop} />
    </>,
  );
  assert.match(text(r), /kcal/);
  const fasting = r.root.findAll((n) => n.props?.accessibilityLabel === 'Fasting' && typeof n.props?.onPress === 'function')[0]!;
  await act(async () => fasting.props.onPress());
  assert.deepEqual(kinds, ['fasting']);
  const fixed = await render(t, <KindSwitch day={{ ...day, fixed: true }} onKind={noop} onComplete={noop} />);
  assert.match(text(fixed), /This day has ended/);
});

test('meals in order with the workout between them; entries show name, portion, protein', async (t) => {
  const { day } = await aDay({ quick: true });
  const slots = [...day.mealSlots];
  const order = timeline(slots, [{ id: 'w', startedAt: `${DAY}T11:00:00.000+05:30`, endedAt: `${DAY}T12:00:00.000+05:30` }]);
  assert.deepEqual(order.map((x) => (x.kind === 'workout' ? 'workout' : x.slot.name)), ['Breakfast', 'workout', 'Lunch', 'Snacks', 'Dinner']);
  const breakfast = day.entries.filter((e) => e.mealSlotId === slots[0]!.id);
  const r = await render(t, <MealSection name="Breakfast" usualTime="08:00" entries={breakfast} units={UNITS} hide={false} food={() => ({ kind: 'food', basisUnit: 'g' })} onEntry={noop} onEntryMenu={noop} onMealMenu={noop} onAdd={noop} />);
  const s = text(r);
  assert.match(s, /Breakfast · 08:00/);
  assert.match(s, /80 g/);
  assert.match(s, /protein/);
});

test('an open Nutrients sheet and entry and meal menus follow what an agent logs or deletes', async (t) => {
  const { engine, day } = await aDay();
  const r = await render(t, <LiveNutrientsSheet engine={engine} day={DAY} units={UNITS} />);
  await act(async () => void (await engine.settled()));
  const energy = () => text(r).match(/[\d,]+ kcal/)![0];
  const before = energy();
  await act(async () => {
    await engine.run('log_food', { at: `${DAY}T19:00:00.000+05:30`, items: [{ foodId: 'f-in-roti', amount: 40 }] });
    await engine.settled();
  });
  assert.notEqual(energy(), before, 'the new entry counts');
  const e = day.entries[0]!;
  const menu = await render(t, <EntryMenu engine={engine} entryId={e.id} day={DAY} close={noop} then={noop} onEdit={noop} />);
  const meal = await render(t, <MealMenu engine={engine} slotId={e.mealSlotId} day={DAY} close={noop} then={noop} />);
  await act(async () => void (await engine.settled()));
  assert.match(text(menu), new RegExp(e.name.split(',')[0]!));
  await act(async () => {
    for (const x of day.entries.filter((y) => y.mealSlotId === e.mealSlotId)) await engine.run('delete_food_entry', { entryId: x.id });
    await engine.settled();
  });
  assert.match(text(menu), /Not there any more/);
  assert.match(text(meal), /nothing logged in it now/);
});

test('an agent editing an entry shows on its row', async (t) => {
  const { engine, day } = await aDay();
  const e = day.entries[0]!;
  const r = await render(t, <MealSection name="Breakfast" usualTime="08:00" entries={[e]} units={UNITS} hide={false} food={() => ({ kind: 'food', basisUnit: 'g' })} onEntry={noop} onEntryMenu={noop} onMealMenu={null} onAdd={noop} />);
  const version = String(engine.read('food_entries', { id: e.id }, [], 1)[0]!.version);
  await act(async () => scope.marks!.hint({ by: 'Claude', docs: [{ entity: 'food_entries', id: e.id, base: version }] }));
  assert.match(text(r), /Claude is editing/);
});

test('the tray stays one line, opens to show and take out what waits, and logs it all with one Undo', async (t) => {
  const { engine, day } = await aDay();
  const { tray } = await import('./tray');
  const { TrayBar } = await import('./TrayBar');
  const { snackbar } = await import('../../ui/snackbar/snackbar');
  tray.clear();
  tray.add({ foodId: 'f-in-roti', name: 'Roti', amount: 40, portionId: null, quantity: null, text: '40 g', energyJ: 100 * KCAL, proteinG: 3, origin: 'search' });
  tray.add({ foodId: 'f-in-dal-tadka', name: 'Dal', amount: 150, portionId: null, quantity: null, text: '150 g', energyJ: null, proteinG: 9, origin: 'recent' });
  const r = await render(t, <TrayBar slot={day.mealSlots[2]!} at={() => `${DAY}T17:00:00.000+05:30`} units={UNITS} hide={false} />);
  const name = `Log to ${day.mealSlots[2]!.name}`;
  assert.match(text(r), /2 foods/);
  assert.match(text(r), /at least 100 kcal/, 'the dal lists no energy');
  assert.doesNotMatch(text(r), /Roti/, 'more than one is counted, so it stays one line');
  // Opened: each with its amount, one that lists no energy says so, and a cross takes it out.
  opened.sheets.length = 0;
  await act(async () => r.root.findByProps({ accessibilityHint: 'Shows what you picked' }).props.onPress());
  const sheet = await render(t, <>{opened.sheets.at(-1)!()}</>);
  assert.match(text(sheet), /40 g · 100 kcal/);
  assert.match(text(sheet), /150 g · energy not listed/);
  assert.match(text(sheet), /at least 100 kcal · 12 g protein/);
  const [roti] = tray.getState().items;
  await act(async () => sheet.root.findAll((n) => n.props?.accessibilityLabel === 'Remove Roti, 40 g' && n.props.onPress)[0]!.props.onPress());
  assert.match(text(r), /Dal/, 'a lone food is named');
  assert.ok(r.root.findAll((n) => n.props?.accessibilityLabel === 'Remove Dal').length);
  await act(async () => tray.add(roti!));
  const add = r.root.findAll((n) => n.props?.label === name && typeof n.props?.onPress === 'function')[0]!;
  await act(async () => add.props.onPress());
  await engine.settled();
  assert.equal(tray.getState().items.length, 0);
  const after = (await engine.query('get_day', { day: DAY })).output as FoodDay;
  assert.equal(after.entries.length, 4);
  assert.match(snackbar.getState().snack!.message, /Logged 2 foods/);
  await act(async () => void (await snackbar.getState().snack!.undo()));
  assert.equal(((await engine.query('get_day', { day: DAY })).output as FoodDay).entries.length, 2);
});

test('a row re-logs by the portion it was last logged with, also when that is not the first portion', () => {
  const food = { id: 'f-milk', kind: 'food' as const, name: 'Milk', brand: null, sourceId: 'bls', basisAmount: 100, basisUnit: 'ml' as const, energyJ: 270_000, proteinG: 3.4, portions: [], portion: { id: 'p-glass', label: 'Glass', basisAmount: 250 } };
  const a = rowAmount(food, { quantity: 2, portion: { label: 'Cup', basisAmount: 240 }, portionId: 'p-cup' }, UNITS);
  assert.deepEqual([a.portionId, a.quantity, a.basisAmount, a.text], ['p-cup', 2, 480, '2 × Cup']);
});

test('a quick add is changed with the same cells it was added with: energy and each macro', async (t) => {
  const r = await render(t, <QuickValues values={{ energy_j: 250 * KCAL, protein_g: 12 }} units={UNITS} group="entry-quick" onChange={noop} />);
  const labels = r.root.findAll((n) => typeof n.props?.label === 'string' && n.props?.group === 'entry-quick').map((n) => n.props.label as string);
  assert.deepEqual([...new Set(labels)], ['Energy', 'Protein', 'Carbohydrate', 'Fat', 'Alcohol']);
});
