// Every thing of theirs in a list has its icon, and the icon says what kind it is: an exercise by what it is done with,
// a food by its kind. A PR row has its medal, and each record its own name and figure. (That no row goes without one
// unsaid is the type of NavRow.)
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { EQUIPMENT, resolveUnits, weeksEnding, type EquipmentId, type RecordBest } from '@swole/shared';
import { exerciseGlyph } from '../features/exercises/present';
import type { LibraryExercise } from '../features/exercises/library';
import { foodGlyph } from '../features/diet/lists';
import { FoodRow } from '../features/diet/FoodRow';
import { MealSection, type DayEntry } from '../features/diet/DayParts';
import { RecordRows } from '../features/social/RecordRows';
import { lifestyleEngine } from '../../test/lifestyle-kit';
import { scope } from '../../test/stubs/user-scope';
import { createLiveMarks } from '../data/marks';
import { FoodAdder } from '../features/diet/FoodAdder';
import { Strength } from '../features/progress/Training';
import type { LiftView } from '../features/progress/lifts';
import { SearchField } from './SearchField';
import { CheckRow } from './ToggleRow';
import { Badge } from './Badge';
import { Medal } from './Medal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(el)));
  t.after(() => act(async () => r.unmount()));
  return r;
};
const badges = (r: ReactTestRenderer) => r.root.findAllByType(Badge).map((b) => b.props.glyph as string);
const noop = () => {};

test('an exercise wears what it is done with, and lists of a gym hold more than one shape', () => {
  const by = (id: EquipmentId) => exerciseGlyph({ equipment: [id] });
  assert.deepEqual([by('barbell'), by('dumbbell'), by('cable'), by('machine'), by('bodyweight'), by('bands'), by('treadmill')], ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight', 'band', 'cardio']);
  assert.ok(new Set(EQUIPMENT.map((e) => by(e.id))).size >= 9);
  // The first is the one its line names; an exercise that is gone still has one.
  assert.equal(exerciseGlyph({ equipment: ['cable', 'bench'] }), 'cable');
  assert.equal(exerciseGlyph(undefined), 'muscle');
});

test('a PR row: the exercise, its medal, and each record by name with its own figure', async (t) => {
  const best = (exerciseId: string, exerciseName: string, kind: string, value: number): RecordBest => ({ exerciseId, exerciseName, kind, value, workoutId: '00000000-0000-4000-8000-000000000001', at: '2026-12-20T10:00:00.000Z' });
  const library = { get: (id: string) => (id === 'bench' ? { equipment: ['barbell'] } : { equipment: ['cable'] }) as never as LibraryExercise };
  let asked = '';
  const records = [best('bench', 'Bench press', 'e1rm', 98), best('bench', 'Bench press', 'heaviest', 85), best('bench', 'Bench press', 'session_volume', 2400), best('bench', 'Bench press', 'set_volume', 680), best('row', 'Cable row', 'heaviest', 60)];
  const r = await render(t, <RecordRows records={records} library={library} units={resolveUnits(null)} onCompare={(id) => (asked = id)} />);
  assert.deepEqual(badges(r), ['barbell', 'cable']);
  assert.equal(r.root.findAllByType(Medal).length, 2);
  const words = r.root.findAll((n) => typeof n.type === 'string' && n.children.length === 1 && typeof n.children[0] === 'string').map((n) => n.children[0]);
  for (const word of ['Heaviest', '85 kg', 'Session volume', 'Set volume', 'e1RM']) assert.ok(words.includes(word), `"${word}" stands on its own: ${words.join(' | ')}`);
  const row = r.root.findAll((n) => typeof n.type === 'string' && String(n.props.accessibilityLabel ?? '').startsWith('Bench press'))[0]!;
  assert.match(row.props.accessibilityLabel, /^Bench press, e1RM .*, Heaviest 85 kg, Session volume .*, Set volume .*, gold medal$/);
  await act(async () => r.root.findAll((n) => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith('Bench press'))[0]!.props.onPress());
  assert.equal(asked, 'bench');
});

test('foods: a drink, a supplement, a recipe, a plain food and energy typed in each look their part, found or logged', async (t) => {
  const food = { id: 'f', kind: 'food', name: 'Milk', brand: null, sourceId: 'own', basisAmount: 100, basisUnit: 'ml', energyJ: null, proteinG: null, portions: [], portion: null } as const;
  assert.deepEqual([foodGlyph(food), foodGlyph({ kind: 'supplement', basisUnit: 'unit' }), foodGlyph({ kind: 'recipe', basisUnit: 'g' }), foodGlyph({ kind: 'food', basisUnit: 'g' }), foodGlyph(null)], ['glass', 'pill', 'pot', 'food', 'food']);
  const units = { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' } as const;
  assert.deepEqual(badges(await render(t, <FoodRow food={food} last={null} units={units} hide={false} onOpen={noop} onAdd={noop} />)), ['glass']);
  scope.engine = lifestyleEngine({ now: () => new Date('2026-12-19T16:00:00.000Z') }).engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const entry = (id: string, foodId: string | null) => ({ id, foodId, name: id, at: '2026-12-19T08:10:00.000+05:30', note: '', quantity: 100, portion: null, values: {} }) as never as DayEntry;
  const day = await render(t, <MealSection name="Lunch" usualTime={null} entries={[entry('Dal', 'dal'), entry('Typed in', null), entry('Deleted since', 'gone')]} units={units} hide={false} food={(id) => (id === 'dal' ? { kind: 'recipe', basisUnit: 'g' } : null)} onEntry={noop} onEntryMenu={noop} onMealMenu={null} onAdd={noop} />);
  assert.deepEqual(badges(day), ['pot', 'energy', 'food']);
});

test('a lift wears the same icon in Strength and where you tick the lifts to follow', async (t) => {
  const lift: LiftView = { id: 'bench', name: 'Bench', glyph: 'barbell', display: {}, best: [], points: [], relative: [] };
  assert.deepEqual(badges(await render(t, <Strength lifts={[lift]} weeks={weeksEnding('2026-12-20', 4)} units={resolveUnits(null)} hide={false} onOpen={noop} onChoose={noop} />)), ['barbell']);
  const ticked = await render(t, <CheckRow badge="barbell" label="Bench" checked onToggle={noop} />);
  assert.deepEqual(badges(ticked), ['barbell']);
});

test('a food found for a recipe has its icon, and a tap anywhere on its row, the plus too, adds it', async (t) => {
  const { engine } = lifestyleEngine({ now: () => new Date('2026-12-19T16:00:00.000Z') });
  const added: string[] = [];
  const r = await render(t, <FoodAdder engine={engine} placeholder="Search" label="Search foods" detail={() => undefined} onAdd={(f) => added.push(f.name)} />);
  await act(async () => r.root.findByType(SearchField).props.onChangeText('roti'));
  assert.ok(badges(r).length && badges(r).every((g) => ['food', 'pot'].includes(g)), badges(r).join());
  const plus = r.root.findAll((n) => (n.type as { name?: string }).name === 'Glyph' && n.props.name === 'plus')[0]!;
  let at = plus.parent;
  while (at && typeof at.props.onPress !== 'function') at = at.parent;
  assert.ok(at, 'the plus is inside what a tap presses');
  await act(async () => at!.props.onPress());
  assert.equal(added.length, 1);
});
