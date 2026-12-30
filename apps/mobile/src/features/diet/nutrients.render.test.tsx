/// <reference types="node" />
// Nutrients stand in one component on every screen (ADR 0094): closed groups that say what matters, one open at a time,
// no nutrient twice, an unknown never a zero. No screen lays them out, or puts them in an order, itself.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { KCAL, NUTRIENTS, groupNutrients, type DietWeek, type NutrientId } from '@swole/shared';
import { NumberCell } from '../../ui/NumberCell';
import { NutrientsSheet } from './DayParts';
import { FoodTrends } from './FoodTrends';
import type { FoodDay } from './IntakeChart';
import { NutrientGroups, type Eaten } from './NutrientGroups';
import type { DietUnits } from './format';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UNITS: DietUnits = { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' };
const noop = () => {};
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};
type Json = string | null | { children: Json[] | null } | Json[];
const words = (j: Json): string[] => (j === null ? [] : typeof j === 'string' ? [j] : Array.isArray(j) ? j.flatMap(words) : words(j.children ?? []));
const shown = (r: ReactTestRenderer) => words(r.toJSON() as Json);
const press = (r: ReactTestRenderer, label: RegExp) => {
  const b = r.root.findAll((n) => typeof n.props?.onPress === 'function' && label.test(String(n.props.accessibilityLabel ?? n.props.label ?? '')))[0];
  assert.ok(b, String(label));
  return act(async () => b.props.onPress());
};
const open = (r: ReactTestRenderer, group: string) => press(r, new RegExp(`^${group}(,|$)`));
/** What a screen reader hears of the rows that are open. */
const lines = (r: ReactTestRenderer) => r.root.findAll((n) => typeof n.type === 'string' && n.props.accessible === true && n.props.accessibilityLabel).map((n) => String(n.props.accessibilityLabel));
/** The groups' lines, and which is open. */
const groups = (r: ReactTestRenderer) => r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityState?.expanded !== undefined).map((n) => [n.props.accessibilityLabel, n.props.accessibilityState.expanded]);
const some: Partial<Record<NutrientId, Eaten>> = {
  energy_j: { amount: 2000 * KCAL, reference: null, listed: 'all' },
  protein_g: { amount: 107, reference: 54, listed: 'all' },
  iron_mg: { amount: 5.96, reference: 19, listed: 'some' },
  vitamin_b12_ug: { amount: 0, reference: 2.2, listed: 'some' },
  vitamin_d_ug: { amount: 0, reference: 15, listed: 'all' },
  iodine_ug: { amount: 0, reference: 140, listed: 'none' },
};
const eaten = (id: NutrientId): Eaten => some[id] ?? { amount: 1, reference: null, listed: 'all' };

test('read: closed groups that say what matters; one opens at a time; what is not known is never a zero', async (t) => {
  const r = await render(t, <NutrientGroups units={UNITS} eaten={eaten} pinned={['iron_mg', 'vitamin_b12_ug', 'vitamin_d_ug']} />);
  assert.deepEqual(groups(r), [
    ['Macros, Energy, 2,000 kcal. Protein, 107 g, 198% of the reference', false],
    ['Sugars and fats, Sugars, 1 g. Saturated fat, 1 g', false],
    ['Minerals, Iron, at least 5.96 mg, 31% of the reference', false],
    ['Vitamins, Vitamin D, 0 µg, 0% of the reference. Vitamin B12, not known', false],
    ['Other, Water, 1 g', false],
  ]);
  const closed = shown(r).join(' ');
  assert.match(closed, /2,000 kcal · Protein 198%/);
  assert.match(closed, /Iron 31%\+/);
  assert.match(closed, /D 0% · B12 –/);
  assert.match(closed, /\+ at least: some of the food doesn’t list it · – not known · % of your daily reference/);
  assert.deepEqual(lines(r), []);
  await open(r, 'Minerals');
  assert.equal(lines(r).length, groupNutrients().find((g) => g.id === 'minerals')!.nutrients.length);
  assert.ok(lines(r).includes('Iodine, not known'));
  await open(r, 'Vitamins');
  assert.deepEqual(groups(r).filter((g) => g[1]).map((g) => String(g[0]).split(',')[0]), ['Vitamins'], 'the one before closed');
});

test('read: every nutrient once, over all groups', async (t) => {
  const r = await render(t, <NutrientGroups units={UNITS} eaten={eaten} />);
  for (const g of groupNutrients()) await open(r, g.label);
  assert.deepEqual(lines(r).map((l) => l.split(',')[0]).sort(), NUTRIENTS.map((n): string => n.label).sort());
});

test('read: hidden energy is hidden on its line, in its row and for a screen reader', async (t) => {
  const r = await render(t, <NutrientGroups units={UNITS} hide eaten={eaten} />);
  await open(r, 'Macros');
  assert.doesNotMatch(JSON.stringify(r.toJSON()), /2,000/);
});

test('typed in: macros open, the rest closed and out of the keypad’s reach; what is filled shows on its line; an error opens its group', async (t) => {
  let now: object = {};
  const field = (values: object, error: { id: NutrientId; text: string } | null = null) => <NutrientGroups units={UNITS} values={values} error={error} onChange={(v) => (now = v)} />;
  const r = await render(t, field({ sugars_g: 4 }));
  const reach = () => r.root.findAllByType(NumberCell).filter((c) => !c.props.hidden).map((c) => c.props.label);
  assert.deepEqual(reach(), ['Energy', 'Protein', 'Carbohydrate', 'Fat', 'Fibre']);
  assert.match(shown(r).join(' '), /Sugars 4 g/);
  await act(async () => r.root.findAllByType(NumberCell).find((c) => c.props.label === 'Protein')!.props.onCommit(12));
  assert.deepEqual(now, { sugars_g: 4, protein_g: 12 });
  await open(r, 'Minerals');
  assert.deepEqual(reach(), groupNutrients().find((g) => g.id === 'minerals')!.nutrients.map((n) => n.label));
  await act(async () => r.update(field({}, { id: 'energy_j', text: 'Energy is needed' })));
  assert.equal(reach()[0], 'Energy');
  assert.match(shown(r).join(' '), /Energy is needed/);
});

test('chosen: what is picked shows on its group’s line, and a tap gives the nutrient', async (t) => {
  let got = '';
  const r = await render(t, <NutrientGroups units={UNITS} only={NUTRIENTS.map((n) => n.id).filter((id) => id !== 'energy_j')} picked={['zinc_mg', 'iron_mg']} onPick={(id) => (got = id)} />);
  assert.match(shown(r).join(' '), /Iron · Zinc/);
  await open(r, 'Macros');
  assert.ok(!shown(r).includes('Energy'));
  await press(r, /^Protein$/);
  assert.equal(got, 'protein_g');
});

test('the day and the weeks both read through it', async (t) => {
  const day = { day: '2026-12-19', entries: [{}, {}], totals: NUTRIENTS.map((n) => ({ nutrient: n.id, total: n.id === 'iron_mg' ? 3 : 0, missing: n.id === 'iron_mg' ? 1 : 2, reference: 19 })) } as unknown as FoodDay;
  const d = await render(t, <NutrientsSheet day={day} pinned={['iron_mg']} units={UNITS} hide={false} />);
  assert.equal(d.root.findAllByType(NutrientGroups).length, 1);
  assert.match(shown(d).join(' '), /Iron 16%\+/);
  const whole = { from: '2026-12-01', to: '2026-12-28', completeDays: 3, intakeJ: 9e6, targetJ: null, proteinG: 100, proteinPerKg: null } as unknown as DietWeek;
  const nutrients = [{ nutrient: 'iron_mg', unit: 'mg', meanTotal: 9.5, reference: 19, missingShare: 0.4 }];
  const w = await render(t, <FoodTrends weeks={[whole]} whole={whole} summary={{ nutrients, weeks: null }} units={UNITS} hide={false} pinned={['iron_mg']} />);
  assert.deepEqual(groups(w).map((g) => g[0]), ['Minerals, Iron, at least 9.5 mg, 50% of the reference']);
});

test('no other screen lists nutrients: not the catalogue, not a grouping, not a hand-written row of them', () => {
  const src = join(import.meta.dirname, '../..');
  const lists = (code: string) =>
    /\bNUTRIENTS\b(?!\.find\()|\bNUTRIENT_GROUPS\b|\b(groupNutrients|orderNutrients)\(/.test(code.replace(/^import[^;]*;$/gm, '')) || (code.match(/label: '(Protein|Carbs|Carbohydrate|Fat|Fibre)'|'(Protein|Carbohydrate|Fat|Fibre) \(g\)'/g)?.length ?? 0) > 2;
  assert.ok(lists('NUTRIENTS.map(x)') && lists('groupNutrients()') && lists("{label: 'Protein'},{label: 'Carbs'},{label: 'Fat'}") && !lists('NUTRIENTS.find(x)'));
  const own = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && lists(readFileSync(join(src, f), 'utf8'))).map((f) => f.replaceAll('\\', '/'));
  // The day's rings and bars, and a plan's targets (which hold water by volume): the two that are no list of a food's nutrients.
  assert.deepEqual(own.sort(), ['app/(app)/(main)/diet/targets.tsx', 'features/diet/IntakeChart.tsx', 'features/diet/NutrientGroups.tsx']);
});
