// The import from SwoleGPT, tried on made-up accounts that cover everything an account can hold (sample.ts): each one
// converts, fits Swole's own schemas and its database's limits, and says what it changed or left out (proof.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { derivedUuid, type BodyMeasurement } from '@swole/shared';
import { RULES, type Rule } from './common.js';
import { convert, type Converted } from './convert.js';
import type { OldAccount, OldWorkout } from './input.js';
import { LISTS, accountedFor, fits, leftBy, made, setting, settingIn } from './proof.js';
import { accountFrom } from './sample-account.js';
import { NOW, randomFrom } from './sample.js';

const KINDS = Object.keys(LISTS) as (keyof typeof LISTS)[];
const byId = (xs: readonly { id: string }[]) => [...xs].sort((x, y) => (x.id < y.id ? -1 : 1));

/** A weigh-in of Swole's own, 70 kg at this moment. */
const mineOn = (ms: unknown): BodyMeasurement[] => (typeof ms !== 'number' || ms < 0 || ms > NOW ? [] : [{ id: derivedUuid('mine', String(ms)), at: new Date(Math.floor(ms)).toISOString().replace('Z', '+00:00'), kind: 'weight', side: 'none', pose: 'none', value: 70, method: 'manual', sourceId: derivedUuid('mine'), externalId: null, note: '' }]);

const SEEDS = 1200;
test(`${SEEDS} made-up accounts: each converts, fits Swole, and says what changed`, () => {
  const seen = new Set<Rule>();
  let sets = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = randomFrom(seed);
    const a = accountFrom(r);
    const weighIns = seed % 4 === 0 ? a.weights.filter((_, i) => i % 2 === 0).flatMap((w) => mineOn(w.recordedAt)) : [];
    const to = { ...(seed % 3 === 0 ? settingIn(r.pick(['America/New_York', 'Pacific/Kiritimati', 'Africa/Monrovia', 'Australia/Lord_Howe'])) : setting), weighIns };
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
    const other = made(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? [...v].reverse() : v])));
    for (const k of KINDS) assert.deepEqual(byId(other[k]), byId(m[k]), `account ${seed}: ${k}`);
  }
});

test('a second import with nothing new makes nothing, whatever Swole’s lists have come to hold since', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const a = accountFrom(randomFrom(seed));
    const first = made(a);
    const again = made(a, settingIn('Asia/Kolkata', { already: leftBy(first), exercisesNamed: () => [], food: () => null }));
    for (const k of KINDS) assert.deepEqual(again[k], [], `account ${seed}: ${k}`);
    assert.deepEqual(again.origins, []);
  }
});

test('a later import only adds, links the new to what is there, and is not upset by what was changed or deleted', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = randomFrom(seed);
    const a = accountFrom(r);
    const more = accountFrom(randomFrom(seed + 10_000));
    const first = made(a);
    const already = leftBy(first);
    const later = Object.fromEntries(
      Object.entries(a).map(([k, v]) => {
        if (!Array.isArray(v)) return [k, v];
        const kept = (v as { id: string; updatedAt?: number }[]).filter(() => r.chance(0.6)).map((x) => (typeof x.updatedAt === 'number' && !('draft' in x) ? { ...x, updatedAt: NOW - 5 } : x));
        return [k, [...kept, ...(more[k as keyof OldAccount] as { id: string }[]).map((x) => ({ ...x, id: `new ${x.id}` }))]];
      }),
    );
    const second = made(later, settingIn('Asia/Kolkata', { already, templateNames: ['Push', 'push 2', ...first.templates.map((t) => t.name)] }));
    try {
      fits(second, already);
      for (const k of KINDS) for (const x of second[k]) assert.ok(!already.has(x.id), `${k} ${x.id} was made twice`);
    } catch (e) {
      throw new Error(`account ${seed}: ${(e as Error).message}`, { cause: e });
    }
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
            loadFraction: 1,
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
  assert.deepEqual(rulesOf(m), ['number-in-note', 'set-not-done']);
  assert.deepEqual(m.offers[0]!.rule, { climb: 'reps', from: 6, to: 8, step: 1, loadStepKg: 2.5, missLimit: null, deloadPercent: null, sets: [] });
});

const NOTHING = { account: 'old-1', workouts: [], templates: [], routines: [], exercises: [], foodLog: [], meals: [], weights: [] };
const rulesOf = (m: Converted) => m.changes.map((c) => c.rule);
const T = Date.parse('2026-10-05T01:00:00.000Z');

test('food, by hand: portions, energy and a person’s own meal', () => {
  const m = made({
    ...NOTHING,
    meals: [{ id: 'm1', sourceId: 'custom', sourceFoodId: 'm1', name: 'Dal rice', nutrientsPer100g: { energy_kcal: 120, protein_g: 4, fiber_g: 2 }, measures: [{ label: '1 serving', grams: 350 }], ingredients: [{ food: { id: 'x', sourceId: 'cofid-2021', name: 'Rice' }, grams: 200 }], updatedAt: T }],
    foodLog: [
      { id: 'e1', day: '2026-10-05', meal: 'lunch', food: { id: 'm1', sourceId: 'custom', name: 'Dal rice' }, grams: 700, portion: { label: '1 serving', gramsPerUnit: 350, quantity: 2 }, nutrientsPer100g: { energy_kcal: 120, protein_g: 4, fiber_g: 2 }, loggedAt: T, updatedAt: T },
      { id: 'e2', day: '2026-10-04', meal: 'dinner', food: { id: 'a:1', sourceId: 'afcd-r3', name: 'Vegemite' }, grams: 5, nutrientsPer100g: { sodium_mg: 3300, ash_g: 9 }, loggedAt: T, updatedAt: T },
    ],
  });
  const [meal, vegemite] = m.foods;
  assert.deepEqual([meal!.current.values, meal!.portions[0]!.basisAmount], [{ energy_j: 502_080, protein_g: 4, fibre_g: 2 }, 350]);
  assert.match(vegemite!.current.sourceNote!, /Food Standards Australia New Zealand.*CC BY-SA/);
  const [e1, e2] = m.entries;
  assert.deepEqual([e1!.food, e1!.quantity, e1!.portion, e1!.at], [{ id: meal!.id, revision: 1 }, 2, { label: '1 serving', basisAmount: 350 }, '2026-10-05T06:30:00.000+05:30']);
  assert.deepEqual([e2!.food!.id, e2!.quantity, e2!.portion, e2!.at], [vegemite!.id, 5, null, '2026-10-04T23:59:00.000+05:30']);
  assert.deepEqual(rulesOf(m).sort(), ['ash', 'food-own', 'food-time', 'no-place']);
});

test('a day weighed in both apps keeps Swole’s weigh-in, and a workout goes by it', () => {
  const H = 3_600_000;
  const weights = [T - 48 * H, T + H].map((recordedAt, i) => ({ id: `b${i}`, metricId: 'body-mass' as const, value: 80 + i, recordedAt, updatedAt: T }));
  const workouts: OldWorkout[] = [{ id: 'w', title: 'Push', status: 'completed', startedAt: T + 2 * H, endedAt: T + 3 * H, exercises: [{ id: 'e', name: 'Bench', catalogExerciseId: 'cat-bench', metrics: [{ key: 'reps', kind: 'count' }], setTypes: ['main'], sets: [{ id: 's', typeId: 'main', completed: true, completedAt: T + 2 * H, values: { reps: 5 } }] }] }];
  const a = { ...NOTHING, weights, workouts };
  const alone = made(a);
  assert.deepEqual([alone.weights.map((w) => w.value), alone.workouts[0]!.bodyMassKg], [[80, 81], 81]);
  const [mine] = mineOn(T);
  const both = made(a, settingIn('Asia/Kolkata', { weighIns: [{ ...mine!, at: '2026-10-05T06:30:00.000+05:30' }] }));
  assert.deepEqual([both.weights.map((w) => w.value), rulesOf(both)], [[80], ['weight-there']]);
  assert.deepEqual([both.workouts[0]!.bodyMassKg, both.workouts[0]!.bodyMassWeighInId], [70, null]);
  // The day is the one in the zone they picked, wherever they were when they weighed in.
  const abroad = (at: string) => made({ ...a, workouts: [] }, settingIn('Asia/Kolkata', { weighIns: [{ ...mine!, at }] })).weights.map((w) => w.value);
  assert.deepEqual([abroad('2026-10-04T15:30:00.000-04:00'), abroad('2026-10-05T23:30:00.000-04:00')], [[80], [80, 81]]);
  // One that came over before stays, though Swole has one that day since.
  assert.deepEqual(rulesOf(made(a, settingIn('Asia/Kolkata', { already: leftBy(alone), weighIns: [...alone.weights, ...mineOn(T)] }))), []);
  // A later workout goes by what is in Swole now, and not by a weigh-in that was deleted since.
  const later = (weighIns: readonly BodyMeasurement[]) => made({ ...a, workouts: [...workouts, { ...workouts[0]!, id: 'later' }] }, settingIn('Asia/Kolkata', { already: leftBy(alone), weighIns })).workouts.map((w) => [w.bodyMassKg, w.bodyMassWeighInId]);
  assert.deepEqual([later(alone.weights), later(alone.weights.slice(0, 1)), later([])], [[[81, null]], [[80, null]], [[null, null]]]);
});

test('a routine, by hand: its days point at the right templates', () => {
  const template = (id: string, title: string) => ({ id, title, updatedAt: T, exercises: [] });
  const m = made({
    ...NOTHING,
    templates: [template('p', 'Pull'), template('l', 'Legs')],
    routines: [{ id: 'r', title: 'Split', startDate: '2026-10-05', endDate: '2026-12-31', timeZone: 'Asia/Kolkata', schedule: { kind: 'weekly', days: { mon: 'l', thu: 'p', sat: 'gone' } }, missedPolicy: 'carry', reminder: { time: '06:30' }, history: [{ date: '2026-10-01', templateId: 'p', status: 'done' }], updatedAt: T }],
  });
  const name = (id: string) => m.templates.find((t) => t.id === id)!.name;
  const r = m.routines[0]!;
  assert.ok(r.schedule.kind === 'weekly');
  assert.deepEqual(Object.entries(r.schedule.days).map(([d, t]) => [d, name(t!)]), [['mon', 'Legs'], ['thu', 'Pull'], ['sat', 'Deleted template']]);
  assert.deepEqual([name(r.history[0]!.templateId), r.missedPolicy, r.reminder], ['Pull', 'carry', { time: '06:30' }]);
  assert.deepEqual([rulesOf(m), m.archived.map(name)], [['routine-template'], ['Deleted template']]);
});

test('an own exercise whose share of body weight changed since: the number stays, and the change is listed', () => {
  const dip = { id: 'dip', name: 'My dip', muscles: [{ slug: 'triceps', share: 1 }], loadFraction: 1, categories: ['strength'], equipment: ['bodyweight'], movementPattern: 'other', metrics: [{ key: 'weight', kind: 'weight' }, { key: 'reps', kind: 'count' }], setTypes: ['main'], defaultSetCount: 3, defaultValues: { weight: null, reps: 10 }, custom: true, updatedAt: T };
  const m = made({
    ...NOTHING,
    exercises: [dip],
    workouts: [{ id: 'w', title: 'Dips', status: 'completed', startedAt: T, endedAt: T + 60_000, exercises: [{ id: 'e', catalogExerciseId: 'dip', name: 'My dip', metrics: dip.metrics, setTypes: ['main'], sets: [{ id: 's', typeId: 'main', completed: true, completedAt: T + 1000, values: { weight: 20, reps: 5 } }] }] }],
  });
  assert.deepEqual([m.exercises[0]!.metrics, m.exercises[0]!.defaults, m.exercises[0]!.bodyFraction], [['added_load', 'reps'], { reps: 10 }, 1]);
  assert.deepEqual(m.workouts[0]!.exercises[0]!.sets[0]!.values, { added_load: 20, reps: 5 });
  assert.deepEqual(rulesOf(m), ['muscles-split', 'body-share']);
});

test('a workout that is not over when the export is read comes whole with the next one', () => {
  const w: OldWorkout = { id: 'w', title: 'Push', status: 'completed', startedAt: NOW - 1e6, endedAt: NOW + 1e5, exercises: [{ id: 'e', name: 'Bench', catalogExerciseId: 'cat-bench', metrics: [{ key: 'reps', kind: 'count' }], setTypes: ['main'], sets: [{ id: 's', typeId: 'main', completed: true, completedAt: NOW - 1000, values: { reps: 5 } }] }] };
  const a = { ...NOTHING, workouts: [w] };
  assert.deepEqual(rulesOf(made(a)), ['workout-date']);
  assert.equal(Date.parse(made(a, settingIn('Asia/Kolkata', { now: NOW + 1e6 })).workouts[0]!.endedAt!), NOW + 1e5);
});
