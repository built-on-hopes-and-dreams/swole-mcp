// The import from SwoleGPT, tried on made-up accounts that cover everything an account can hold (sample.ts): each one
// converts, fits Swole's own schemas and its database's limits, and says what it changed or left out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AGGREGATES, SCHEMA, WRITE, customExerciseSchema, exerciseFromCatalogSource, progressionSchema, routineProblem, routineSchema, templateSchema, workoutSchema, type AggregateName, type CatalogSourceRow, type Workout } from '@swole/shared';
import type { z } from 'zod';
import { RULES, plainName, type Rule, type Setting } from './common.js';
import { convert, type Converted } from './convert.js';
import { OUTCOMES, type OldAccount, type OldWorkout } from './input.js';
import { accountFrom } from './sample-account.js';
import { NOW, randomFrom } from './sample.js';

const rows = (JSON.parse(readFileSync(new URL('../../../../data/exercises/exercises.json', import.meta.url), 'utf8')) as { exercises: CatalogSourceRow[] }).exercises;
const list = new Map(rows.map((x) => [x.id, exerciseFromCatalogSource(x)]));
const names = new Map<string, string[]>();
for (const e of list.values()) for (const n of new Set([e.name, ...e.aliases].map(plainName))) names.set(n, [...(names.get(n) ?? []), e.id]);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = uuid(1);

const settingIn = (timeZone: string): Setting => ({
  owner: OWNER,
  timeZone,
  now: NOW,
  exercise: (id) => list.get(id) ?? null,
  exercisesNamed: (n) => names.get(n) ?? [],
  food: (id) => (id === 'known:1' ? { id: 'f-known-1', revision: 2, values: { protein_g: 10 } } : null),
  meals: { breakfast: { id: uuid(11), usualTime: '08:00' }, lunch: { id: uuid(12), usualTime: null }, dinner: { id: uuid(13), usualTime: '23:59' }, snacks: { id: uuid(14), usualTime: '00:00' } },
  weightSource: uuid(20),
  templateNames: ['Push', 'push 2'],
});
const setting = settingIn('Asia/Kolkata');

const made = (a: unknown, to = setting): Converted => {
  const c = convert(a, to);
  if (!c.ok) assert.fail(JSON.stringify(c.problems.slice(0, 3)));
  return c.made;
};

const LISTS = { exercises: 'exercise', templates: 'template', routines: 'routine', workouts: 'workout', foods: 'food', entries: 'food_entry', weights: 'body_measurement' } as const satisfies Partial<Record<keyof Converted, AggregateName>>;

/** Swole takes it: its schemas, every CHECK of every table, no key twice, and every link points at something. */
function fits(m: Converted) {
  const is = (s: z.ZodType, x: unknown) => assert.deepEqual(s.parse(x), x);
  m.workouts.forEach((x) => is(workoutSchema, x));
  m.templates.forEach((x) => is(templateSchema, x));
  m.exercises.forEach((x) => is(customExerciseSchema, x));
  m.routines.forEach((x) => (is(routineSchema, x), assert.equal(routineProblem(x), null)));
  m.offers.forEach((o) => o.rule && is(progressionSchema, o.rule));

  const keys = new Map<string, Set<string>>();
  for (const [k, aggregate] of Object.entries(LISTS) as [keyof typeof LISTS, AggregateName][])
    for (const x of m[k])
      for (const [table, written] of Object.entries(AGGREGATES[aggregate].toRows(OWNER, x as never, {})))
        for (const row of written) {
          const ok = WRITE[table as keyof typeof WRITE].safeParse(row);
          if (!ok.success) assert.fail(`${table}: ${ok.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')} in ${JSON.stringify(row).slice(0, 400)}`);
          const seen = keys.get(table) ?? keys.set(table, new Set()).get(table)!;
          const key = JSON.stringify(SCHEMA[table as keyof typeof SCHEMA].primaryKey.map((c) => row[c]));
          assert.ok(!seen.has(key), `${table} has ${key} twice`);
          seen.add(key);
        }

  const ids = (xs: readonly { id: string }[]) => new Set(xs.map((x) => x.id));
  const own = ids(m.exercises);
  const templates = ids(m.templates);
  const routines = ids(m.routines);
  const foods = ids(m.foods);
  const weights = ids(m.weights);
  for (const e of [...m.workouts, ...m.templates].flatMap((x) => x.exercises)) {
    assert.ok(own.has(e.exerciseId) || list.has(e.exerciseId));
    for (const s of e.sets) assert.ok(e.setTypes.includes(s.type) && Object.keys(s.values).every((v) => e.metrics.includes(v as never)));
  }
  for (const w of m.workouts) {
    assert.ok(w.templateId === null || templates.has(w.templateId));
    assert.ok(w.scheduled === null || routines.has(w.scheduled.routineId));
    assert.ok(w.bodyMassWeighInId === null || weights.has(w.bodyMassWeighInId));
    assert.ok(w.exercises.length > 0);
    // What the database's triggers ask: a set is done within its workout.
    for (const s of w.exercises.flatMap((e) => e.sets)) assert.ok(s.doneAt && Date.parse(s.doneAt) >= Date.parse(w.startedAt) && Date.parse(s.doneAt) <= Date.parse(w.endedAt!));
    assert.ok(Date.parse(w.endedAt!) <= NOW);
  }
  for (const r of m.routines) for (const t of [...(r.schedule.kind === 'weekly' ? Object.values(r.schedule.days) : r.schedule.sequence), ...r.history.map((h) => h.templateId)]) assert.ok(templates.has(t!));
  for (const e of m.entries) assert.ok(e.food && (foods.has(e.food.id) || e.food.id === 'f-known-1') && Date.parse(e.at) <= NOW);
  for (const x of m.exercises) if (x.muscles.length) assert.ok(Math.abs(x.muscles.reduce((a, b) => a + b.share, 0) - 1) < 1e-9);
  for (const a of m.archived) assert.ok(own.has(a) || templates.has(a));
}

/** Nothing goes missing unsaid: every old value is in Swole or on the list of changes. Worked out without the converter's own rules. */
function accountedFor(a: OldAccount, m: Converted) {
  const said = (kind: string, id: string, where: RegExp) => m.changes.some((c) => c.kind === kind && c.id === id && where.test(c.where));
  const left = (kind: string, id: string) => m.changes.some((c) => c.kind === kind && c.id === id && c.now === null && !c.where.includes('.') && !['templateId', 'scheduled'].includes(c.where));
  const isSaved = (x: object) => !('draft' in x);
  const text = (s: string | null | undefined) => s ?? '';
  const count = { workout: m.workouts.length, template: m.templates.length - m.archived.filter((x) => m.templates.some((t) => t.id === x)).length, routine: m.routines.length, 'food entry': m.entries.length, weight: m.weights.length };
  const lists = { workout: a.workouts, template: a.templates, routine: a.routines, 'food entry': a.foodLog, weight: a.weights } as const;
  for (const [kind, old] of Object.entries(lists) as [keyof typeof lists, readonly { id: string }[]][]) assert.equal(old.filter((x) => !left(kind, x.id)).length, count[kind], `every ${kind} moved or is on the list`);

  let next = 0;
  for (const w of a.workouts.filter(isSaved) as OldWorkout[]) {
    if (left('workout', w.id)) continue;
    const now = m.workouts[next++]!;
    assert.equal(Date.parse(now.startedAt), Math.floor(w.startedAt));
    if (now.name !== w.title.trim()) assert.ok(said('workout', w.id, /^title$/));
    if (now.note !== text(w.notes)) assert.ok(said('workout', w.id, /^notes$/));
    if (w.endedAt == null || Date.parse(now.endedAt!) !== Math.floor(w.endedAt)) assert.ok(said('workout', w.id, /^endedAt$/));
    let at = 0;
    w.exercises.forEach((e, i) => {
      const ticked = e.sets.filter((s) => s.completed);
      if (!ticked.length) return assert.ok(said('workout', w.id, new RegExp(`^exercises\\.${i}$`)));
      const x = now.exercises[at++]!;
      assert.equal(x.sets.length, ticked.length);
      if (x.note !== text(e.note)) assert.ok(said('workout', w.id, new RegExp(`^exercises\\.${i}\\.note$`)));
      e.sets.forEach((s, j) => {
        const here = `exercises\\.${i}\\.sets\\.${j}`;
        if (!s.completed) return assert.ok(said('workout', w.id, new RegExp(`^${here}$`)));
        const set = x.sets[ticked.indexOf(s)]!;
        assert.equal(set.type, s.typeId);
        const words = m.changes.filter((c) => c.rule === 'number-in-note' && c.kind === 'workout' && c.id === w.id && c.where === `exercises.${i}.sets.${j}`).map((c) => String(c.now));
        const inColumns = Object.values(set.values);
        const numbers = Object.values(s.values).filter((v) => v != null);
        assert.equal(inColumns.length + words.length, numbers.length, 'each number is in a column or in the note');
        for (const v of numbers) assert.ok(inColumns.includes(v) || words.some((t) => t.includes(String(v))), `${v} is kept`);
        for (const t of words) assert.ok(set.note.includes(t) || said('workout', w.id, new RegExp(`^${here}\\.note$`)));
        if (!set.note.endsWith(text(s.note))) assert.ok(said('workout', w.id, new RegExp(`^${here}\\.note$`)));
        if (s.completedAt == null || Date.parse(set.doneAt!) !== Math.floor(s.completedAt)) assert.ok(said('workout', w.id, new RegExp(`^${here}\\.completedAt$`)));
        if (set.restSec !== (s.restSeconds ?? e.restSeconds ?? null)) assert.ok(said('workout', w.id, new RegExp(`^${here}\\.restSeconds$`)));
      });
    });
  }
  for (const c of m.changes) assert.ok(c.rule in RULES);
}

const SEEDS = 1200;
test(`${SEEDS} made-up accounts: each converts, fits Swole, and says what changed`, () => {
  const seen = new Set<Rule>();
  let sets = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = randomFrom(seed);
    const a = accountFrom(r);
    const to = seed % 3 === 0 ? settingIn(r.pick(['America/New_York', 'Pacific/Kiritimati', 'Africa/Monrovia', 'Australia/Lord_Howe'])) : setting;
    try {
      const m = made(a, to);
      fits(m);
      accountedFor(a, m);
      for (const c of m.changes) seen.add(c.rule);
      sets += m.workouts.flatMap((w) => w.exercises.flatMap((e) => e.sets)).length;
    } catch (e) {
      throw new Error(`account ${seed}: ${(e as Error).message}`, { cause: e });
    }
  }
  assert.deepEqual((Object.keys(RULES) as Rule[]).filter((x) => !seen.has(x)), [], 'every rule was met');
  assert.ok(sets > SEEDS, `only ${sets} sets were tried`);
});

test('the same account gives the same result, in whatever order its records arrive', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const a = accountFrom(randomFrom(seed));
    const m = made(a);
    assert.deepEqual(made(structuredClone(a)), m);
    const turned = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? [...v].reverse() : v]));
    const other = made(turned);
    for (const k of Object.keys(LISTS) as (keyof typeof LISTS)[]) {
      const byId = (xs: readonly { id: string }[]) => [...xs].sort((x, y) => (x.id < y.id ? -1 : 1));
      assert.deepEqual(byId(other[k]), byId(m[k]), `account ${seed}: ${k}`);
    }
  }
});

test('a later import finds everything the first one made, under the same ids', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const a = accountFrom(randomFrom(seed));
    const more = accountFrom(randomFrom(seed + 10_000));
    const later = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? [...v, ...(more[k as keyof OldAccount] as { id: string }[]).map((x) => ({ ...x, id: `new ${x.id}` }))] : v]));
    const first = made(a);
    const second = made(later);
    for (const k of ['workouts', 'entries', 'weights', 'routines', 'templates', 'foods'] as const) {
      const ids = new Set(second[k].map((x) => x.id));
      for (const x of first[k]) assert.ok(ids.has(x.id), `account ${seed}: ${k}`);
    }
    const byId = new Map(second.workouts.map((w) => [w.id, w]));
    const itself = (w: Workout) => [w.name, w.startedAt, w.endedAt, w.note, w.exercises.map((e) => [e.id, e.sets.map((s) => [s.id, s.type, s.restSec, s.doneAt])])];
    for (const w of first.workouts) assert.deepEqual(itself(byId.get(w.id)!), itself(w));
  }
});

test('what no SwoleGPT could have saved stops the import, and says where', () => {
  const good = accountFrom(randomFrom(7));
  const w: OldWorkout = { id: 'w', title: 'Push', status: 'completed', startedAt: NOW - 1e7, endedAt: NOW - 1e6, exercises: [{ id: 'e', name: 'Bench', catalogExerciseId: 'cat-bench', metrics: [{ key: 'reps', kind: 'count' }], setTypes: ['main'], sets: [{ id: 's', typeId: 'main', completed: true, completedAt: NOW - 1e6, values: { reps: 5 } }] }] };
  const stops = (a: unknown, path: string) => {
    const c = convert(a, setting);
    assert.ok(!c.ok && c.problems.some((p) => p.path.startsWith(path)), `${path}: ${c.ok ? 'it went through' : JSON.stringify(c.problems)}`);
  };
  assert.ok(convert({ ...good, workouts: [w] }, setting).ok);
  stops({ ...good, workouts: [{ ...w, mood: 'great' }] }, 'workouts.0');
  stops({ ...good, workouts: [{ ...w, exercises: [{ ...w.exercises[0], tempo: '3-1-1' }] }] }, 'workouts.0.exercises.0');
  stops({ ...good, workouts: [{ ...w, startedAt: '2026-10-01' }] }, 'workouts.0.startedAt');
  stops({ ...good, workouts: [{ ...w, status: 'paused' }] }, 'workouts.0.status');
  stops({ ...good, workouts: [w, w] }, 'workouts.1.id');
  stops({ ...good, steps: [] }, '');
  stops({ ...good, weights: [{ id: 'x', metricId: 'body-mass', value: 401, recordedAt: 1, updatedAt: 1 }] }, 'weights.0.value');
});

test('a field marked as left behind changes nothing', () => {
  const kinds = { workouts: OUTCOMES.workout, templates: OUTCOMES.template, exercises: OUTCOMES.exercise, foodLog: OUTCOMES.foodEntry, meals: OUTCOMES.meal, weights: OUTCOMES.weight } as const;
  const needed = new Set(['sourceId', 'sourceFoodId']);
  for (let seed = 1; seed <= 100; seed++) {
    const a = accountFrom(randomFrom(seed));
    const without: Record<string, unknown> = { ...a };
    for (const [k, outcomes] of Object.entries(kinds) as [keyof typeof kinds, Record<string, string>][]) {
      const gone = Object.keys(outcomes).filter((f) => outcomes[f]!.startsWith('left') && !needed.has(f));
      // updatedAt orders the food log, whose foods take their date from the first entry.
      without[k] = (a[k] as object[]).map((x) => ('draft' in x ? x : Object.fromEntries(Object.entries(x).map(([f, v]) => (gone.includes(f) && f !== 'updatedAt' ? [f, undefined] : [f, v])).filter(([, v]) => v !== undefined))));
    }
    assert.deepEqual(made(without), made(a), `account ${seed}`);
  }
});

test('an ordinary workout, worked through by hand', () => {
  const start = Date.parse('2026-10-05T01:00:00.000Z');
  const min = (n: number) => start + n * 60_000;
  const m = made({
    account: 'old-1',
    workouts: [
      {
        id: 'w1',
        title: 'Pull day',
        notes: 'Good one',
        status: 'completed',
        startedAt: start,
        endedAt: min(55),
        templateId: 't1',
        exercises: [
          {
            id: 'e1',
            catalogExerciseId: 'cat-pullups',
            name: 'Weighted Pull Ups',
            metrics: [{ key: 'weight', kind: 'weight' }, { key: 'reps', kind: 'count' }],
            setTypes: ['warmup', 'main', 'cooldown'],
            units: { weight: 'lb' },
            restSeconds: 120,
            sets: [
              { id: 's1', typeId: 'main', completed: true, completedAt: min(10), values: { weight: 10, reps: 8 }, bodyMassKg: 80 },
              { id: 's2', typeId: 'main', completed: true, completedAt: min(14), values: { weight: 10, reps: 7.5 }, note: 'half rep', restSeconds: 90 },
              { id: 's3', typeId: 'main', completed: false, completedAt: null, values: { weight: 10, reps: 8 } },
            ],
          },
        ],
      },
    ],
    templates: [{ id: 't1', title: 'Pull', updatedAt: start, exercises: [{ id: 'x', catalogExerciseId: 'cat-pullups', sets: [{ id: 'y', typeId: 'main', values: { weight: 10, reps: 8 } }], progression: { rule: 'double-progression', repMin: 6, repMax: 8, step: { kind: 'absolute', si: 2.5 }, increment: 2.5 } }] }],
    routines: [],
    exercises: [],
    foodLog: [],
    meals: [],
    weights: [],
  });
  const w = m.workouts[0]!;
  assert.equal(w.startedAt, '2026-10-05T06:30:00.000+05:30');
  assert.equal(w.endedAt, '2026-10-05T07:25:00.000+05:30');
  assert.deepEqual([w.name, w.note, w.bodyMassKg, w.templateId], ['Pull day', 'Good one', 80, m.templates[0]!.id]);
  const e = w.exercises[0]!;
  assert.deepEqual([e.exerciseId, e.metrics, e.display], ['cat-pullups', ['added_load', 'reps'], { added_load: 'lb' }]);
  assert.deepEqual(e.sets.map((s) => [s.values, s.restSec, s.note]), [
    [{ added_load: 10, reps: 8 }, 120, ''],
    [{ added_load: 10 }, 90, 'Reps 7.5. half rep'],
  ]);
  assert.deepEqual(m.changes.map((c) => c.rule), ['number-in-note', 'set-not-done']);
  assert.deepEqual(m.offers[0]!.rule, { climb: 'reps', from: 6, to: 8, step: 1, loadStepKg: 2.5, missLimit: null, deloadPercent: null, sets: [] });
});
