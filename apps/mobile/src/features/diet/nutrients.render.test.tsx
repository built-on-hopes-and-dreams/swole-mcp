/// <reference types="node" />
// Nutrients stand in the shared groups and order on every screen (ADR 0094): the day's sheet, the food form, and the
// choice of one in the picker; and no screen lists them in an order of its own.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { LABEL_NUTRIENTS, NUTRIENTS, groupNutrients, orderNutrients, type DietWeek } from '@swole/shared';
import { PickerHost, useOpenPicker } from '../../ui/picker/PickerHost';
import { NumberCell } from '../../ui/NumberCell';
import { NavRow } from '../../ui/NavRow';
import { NutrientsSheet } from './DayParts';
import { NutrientFields } from './NutrientFields';
import { NutrientPins } from './NutrientPins';
import { FoodTrends } from './FoodTrends';
import type { FoodDay } from './IntakeChart';
import { NUTRIENT_OPTIONS, pinnedText, type DietUnits } from './format';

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
/** Which of the nutrients' and groups' names are on the page, as they come. */
const names = (all: string[]) => {
  const known = new Set([...NUTRIENTS.map((n): string => n.label), ...groupNutrients().map((g) => g.label), 'Pinned']);
  return all.map((w) => w.replace(/ \((kcal|g|mg|µg)\)$/, '')).filter((w) => known.has(w));
};
const grouped = (ids?: string[]) => groupNutrients(ids).flatMap((g) => [g.label, ...g.nutrients.map((n) => n.label)]);
const press = (r: ReactTestRenderer, label: RegExp) => {
  const b = r.root.findAll((n) => typeof n.props?.onPress === 'function' && label.test(String(n.props.accessibilityLabel ?? n.props.title ?? n.props.label ?? '')))[0];
  assert.ok(b, String(label));
  return act(async () => b.props.onPress());
};

test("the day's sheet: pinned on top in the shared order, every other nutrient once, under its group", async (t) => {
  const day = { entries: [], totals: NUTRIENTS.map((n) => ({ nutrient: n.id, total: 0, missing: 0, reference: null, referenceKind: null })) } as unknown as FoodDay;
  const pinned = ['vitamin_b12_ug', 'iron_mg'];
  const r = await render(t, <NutrientsSheet day={day} pinned={pinned} units={UNITS} hide={false} />);
  assert.deepEqual(names(shown(r)), ['Pinned', 'Iron', 'Vitamin B12', ...grouped(NUTRIENTS.map((n) => n.id).filter((id) => !pinned.includes(id)))]);
});

test("a food's form: the label's nutrients in order, then every group with its name, and nothing moves", async (t) => {
  const r = await render(t, <NutrientFields values={{}} units={UNITS} read={new Set()} readFrom="" energyError={null} onChange={noop} />);
  assert.deepEqual(names(shown(r)), orderNutrients(LABEL_NUTRIENTS).map((n) => n.label));
  await press(r, /^More nutrients \(33\)$/);
  assert.deepEqual(names(shown(r)), grouped());
  const cells = () => r.root.findAllByType(NumberCell);
  assert.deepEqual(cells().filter((c) => c.props.hidden), []);
  assert.deepEqual(cells().map((c) => c.props.order), NUTRIENTS.map((_, i) => i), 'Next goes down the page');
  // Closed again the fields stay mounted, and Next must not go into one nobody can see.
  await press(r, /^Fewer nutrients$/);
  assert.deepEqual(cells().filter((c) => !c.props.hidden).map((c) => c.props.label), orderNutrients(LABEL_NUTRIENTS).map((n) => n.label));
});

const at = { x: 20, y: 100, width: 300, height: 48 };
function Opener() {
  const open = useOpenPicker();
  return <NavRow title="Open" onPress={() => open({ label: 'What looks wrong', anchor: at, options: NUTRIENT_OPTIONS, selected: 'iron_mg', onSelect: noop, onClose: noop })} />;
}

test('choosing the nutrient that looks wrong: the list has the groups as headings', async (t) => {
  const r = await render(t, <PickerHost><Opener /></PickerHost>);
  await press(r, /^Open$/);
  const list = names(shown(r));
  assert.deepEqual(list.slice(list.indexOf('Macros')), grouped());
  // It opens with the chosen one third from the top, its group's name and those before it counted.
  const scroll = r.root.findAll((n) => n.props?.contentOffset)[0]!;
  const row = r.root.findAll((n) => n.props?.accessibilityState?.selected === true)[0]!;
  const height = (row.props.style as (s: { pressed: boolean }) => { height: number })({ pressed: false }).height;
  assert.equal(scroll.props.contentOffset.y / height, grouped().indexOf('Iron') - 2);
});

test('pins are chosen from the same groups, without energy, and read back in the same order', async (t) => {
  let now: string[] = [];
  const r = await render(t, <NutrientPins pinned={['zinc_mg']} onChange={(p) => (now = p)} />);
  assert.deepEqual(names(shown(r)), grouped(NUTRIENTS.map((n) => n.id).filter((id) => id !== 'energy_j')));
  await press(r, /^Protein$/);
  assert.deepEqual(now, ['zinc_mg', 'protein_g']);
  assert.equal(pinnedText(now), 'Pinned: Protein, Zinc');
});

test("the weeks' nutrients against the reference: grouped, whatever order the summary has", async (t) => {
  const whole = { from: '2026-12-01', to: '2026-12-28', completeDays: 3, intakeJ: 9e6, targetJ: null, proteinG: 100, proteinPerKg: null } as unknown as DietWeek;
  const nutrients = ['vitamin_c_mg', 'iron_mg', 'fibre_g', 'sodium_mg', 'protein_g'].map((nutrient) => ({ nutrient, unit: 'mg', meanTotal: 5, reference: 10, missingShare: 0 }));
  const r = await render(t, <FoodTrends weeks={[whole]} whole={whole} summary={{ nutrients, weeks: null }} units={UNITS} hide={false} />);
  assert.deepEqual(names(shown(r)), grouped(nutrients.map((n) => n.nutrient)));
});

test('no screen lists nutrients by the order of the columns', () => {
  const src = join(import.meta.dirname, '../..');
  const lists = (code: string) => /\bNUTRIENT(S|_IDS)\b(?!\.find\(|\.length|[,'" ])/.test(code.replace(/groupNutrients\(NUTRIENT_IDS\.filter/g, ''));
  assert.ok(lists('NUTRIENTS.map(x)') && lists('[...NUTRIENT_IDS]') && !lists('groupNutrients(NUTRIENT_IDS.filter(f))'));
  const own = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && lists(readFileSync(join(src, f), 'utf8')));
  assert.deepEqual(own, []);
});
