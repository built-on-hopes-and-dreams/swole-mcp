/** Whole made-up accounts, for the import's tests. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { z } from 'zod';
import { accountSchema, type OldAccount } from './input.js';
import { oneOfEachId, sample, type Random } from './sample.js';

export function accountFrom(r: Random): OldAccount {
  const some = <K extends Exclude<keyof OldAccount, 'account'>>(k: K) => {
    const [draft, saved] = (accountSchema.shape[k] as unknown as z.ZodArray<z.ZodUnion<[z.ZodType, z.ZodType]>>).element.options;
    return oneOfEachId(Array.from({ length: r.upTo(4) }, () => sample(r.chance(0.05) ? draft : saved, r) as { id: string })) as unknown as OldAccount[K];
  };
  return { account: 'old-1', workouts: some('workouts'), templates: some('templates'), routines: some('routines'), exercises: some('exercises'), foodLog: some('foodLog'), meals: some('meals'), weights: some('weights') };
}

const DAY = 86_400_000;
const dayKey = (at: number) => new Date(at + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * What someone who trained and logged for `weeks` weeks until `now` would have (in India): four workouts, 35 foods and a
 * weigh-in each week, their own exercise and meal, a plan with rules, and a few of the things that need a rule or a choice.
 */
export function everydayAccount(now: number, weeks: number): OldAccount {
  const start = Math.floor(now / DAY) * DAY - weeks * 7 * DAY;
  const weightReps = [{ key: 'weight', kind: 'weight' as const }, { key: 'reps', kind: 'count' as const }];
  const plan = [
    { id: 'push', title: 'Push day', exercises: [['cat-bench', 'Barbell Bench Press', 60], ['cat-barbell-shoulder-press', 'Barbell Shoulder Press', 35], ['cat-triceps-pushdown', 'Triceps Pushdown', 20], ['own-landmine', 'Landmine press', 25]] },
    { id: 'pull', title: 'Pull day', exercises: [['cat-barbell-deadlift', 'Barbell Deadlift', 90], ['cat-lat-pulldown', 'Lat Pulldown', 45], ['cat-pullups', 'Pullups', 0]] },
    { id: 'legs', title: 'Leg day', exercises: [['cat-squat', 'Barbell Squat', 70], ['cat-lat-pulldown', 'Lat Pulldown', 45]] },
  ] as const;
  const muscles = [{ slug: 'chest', share: 0.6 }, { slug: 'front-delt', share: 0.4 }];
  const workouts = Array.from({ length: weeks * 4 }, (_, n): OldAccount['workouts'][number] => {
    const p = plan[n % 3]!;
    const at = start + (Math.floor(n / 4) * 7 + [0, 2, 4, 5][n % 4]!) * DAY + 12.5 * 3_600_000;
    return {
      id: `w${n}`,
      title: p.title,
      status: 'completed',
      startedAt: at,
      // One was left running, as happens.
      endedAt: n === 5 ? null : at + 62 * 60_000,
      templateId: p.id,
      exercises: p.exercises.map(([catalogExerciseId, name, kg], i) => ({
        id: `w${n}e${i}`,
        catalogExerciseId,
        name,
        metrics: weightReps,
        setTypes: ['warmup' as const, 'main' as const],
        ...(catalogExerciseId === 'cat-pullups' ? { loadFraction: 1 } : {}),
        restSeconds: 120,
        sets: Array.from({ length: 4 }, (_, j) => ({
          id: `w${n}e${i}s${j}`,
          typeId: j === 0 ? ('warmup' as const) : ('main' as const),
          // The last set of every tenth workout was planned and not done.
          completed: !(n % 10 === 9 && j === 3),
          completedAt: at + (i * 4 + j + 1) * 3 * 60_000,
          values: { weight: j === 0 ? kg / 2 : kg + Math.floor(n / 6) * 2.5, reps: 10 - j },
          bodyMassKg: 78,
        })),
      })),
    };
  });
  const foods = gunzipSync(readFileSync(new URL('../../../../data/foods/source/foods.ndjson.gz', import.meta.url))).toString().split('\n').filter((l) => /"id":"(usda-sr:(169757|171287|173944|172421|171477)|afcd:F000002)"/.test(l)).map((l) => JSON.parse(l) as { id: string; sourceId: 'usda-sr-legacy' | 'afcd-r3'; name: string; nutrientsPer100g: Record<string, number> });
  const mealNames = ['breakfast', 'lunch', 'snacks', 'dinner', 'dinner'] as const;
  const foodLog = Array.from({ length: weeks * 35 }, (_, n): OldAccount['foodLog'][number] => {
    const at = start + Math.floor(n / 5) * DAY + [3, 8, 11.5, 15, 15.2][n % 5]! * 3_600_000;
    const f = foods[n % foods.length]!;
    return { id: `f${n}`, day: dayKey(at), meal: mealNames[n % 5]!, food: { id: f.id, sourceId: f.sourceId, name: f.name }, grams: 100 + (n % 7) * 20, nutrientsPer100g: f.nutrientsPer100g, loggedAt: at, updatedAt: at };
  });
  const bowl = { energy_kcal: 150, protein_g: 12, carbohydrate_g: 14, fat_g: 5 };
  return {
    account: 'old-everyday',
    workouts: [...workouts, { ...workouts[0]!, id: 'undone', title: 'Meant to', startedAt: start - DAY, endedAt: start - DAY + 60_000, exercises: workouts[0]!.id ? (workouts[0] as { exercises: { sets: object[] }[] }).exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, completed: false, completedAt: null })) })) : [] } as never],
    templates: plan.map((p) => ({
      id: p.id,
      title: p.title,
      updatedAt: start,
      exercises: p.exercises.map(([catalogExerciseId, , kg], i) => ({
        id: `${p.id}${i}`,
        catalogExerciseId,
        restSeconds: 120,
        sets: Array.from({ length: 3 }, (_, j) => ({ id: `${p.id}${i}s${j}`, typeId: 'main' as const, values: { weight: kg, reps: 8 } })),
        ...(i === 0 ? { progression: { rule: 'linear-load' as const, step: { kind: 'absolute' as const, si: 2.5 }, increment: 2.5, deload: { afterMisses: 3, pct: 10 } } } : i === 1 ? { progression: { rule: 'double-progression' as const, repMin: 8, repMax: 12, step: { kind: 'absolute' as const, si: 2.5 }, increment: 2.5 } } : {}),
      })),
    })),
    routines: [{ id: 'plan', title: 'Push pull legs', startDate: dayKey(start), endDate: dayKey(now + 60 * DAY), timeZone: 'Asia/Kolkata', schedule: { kind: 'weekly', days: { mon: 'push', wed: 'pull', fri: 'legs' } }, missedPolicy: 'skip', updatedAt: start }],
    exercises: [{ id: 'own-landmine', name: 'Landmine press', muscles, categories: ['strength'], equipment: ['barbell'], movementPattern: 'vertical-press', metrics: weightReps, setTypes: ['warmup', 'main'], defaultSetCount: 3, defaultValues: { weight: 20, reps: 10 }, custom: true, updatedAt: start }] as never,
    foodLog,
    meals: [{ id: 'custom:bowl', sourceId: 'custom', sourceFoodId: 'bowl', name: 'Curd bowl', nutrientsPer100g: bowl, ingredients: [{ food: { id: 'custom:bowl', sourceId: 'custom', name: 'Curd' }, grams: 200 }], updatedAt: start }],
    weights: Array.from({ length: weeks }, (_, n) => ({ id: `b${n}`, metricId: 'body-mass' as const, value: 80 - n * 0.02, recordedAt: start + n * 7 * DAY + 2 * 3_600_000, updatedAt: start })),
  };
}

const LIVE_EXERCISES = [
  ['cat-bench', 'Barbell Bench Press', [['weight', 'weight'], ['reps', 'count']], []],
  ['cat-incline-db', 'Incline Dumbbell Press', [['weight', 'weight'], ['reps', 'count']], ['left', 'right']],
  ['cat-plank', 'Weighted Plank', [['weight', 'weight', true], ['duration', 'duration']], []],
  ['cat-treadmill', 'Incline Treadmill Walk', [['duration', 'duration'], ['distance', 'distance'], ['incline', 'degree']], []],
  ['cat-pushups', 'Push-Ups', [['reps', 'count']], []],
] as const;

/**
 * An account as the SwoleGPT that is live now exports it (its branch `claude/swole-export-small`: `routes/export.ts` and
 * `live-account.ts`): workouts and templates alone, the other lists empty, each set with the records it held then.
 */
export function liveAccount(now: number, count: number, account: string): OldAccount {
  const exercise = (at: string, n: number, done: ((j: number) => object) | null) => {
    const [id, name, metrics, sides] = LIVE_EXERCISES[n % LIVE_EXERCISES.length]!;
    const setTypes = ['warmup', 'main', ...sides, 'cooldown'];
    const value = (kind: string, j: number) => ({ weight: 20 + (n % 30) * 2.5, count: 5 + ((n + j) % 8), duration: 30 + (n % 600), distance: 1000 + n, degree: n % 5 })[kind]!;
    return {
      id: at,
      // One that is in no list any more.
      ...(n % 125 === 24 ? { name: 'My own thing' } : { catalogExerciseId: id, name }),
      metrics: metrics.map(([key, kind, optional]) => ({ key, kind, ...(optional ? { optional } : {}) })),
      setTypes,
      sets: Array.from({ length: 4 }, (_, j) => ({ id: `${at}s${j}`, typeId: setTypes[j % setTypes.length], values: Object.fromEntries(metrics.map(([key, kind, optional]) => [key, optional ? null : value(kind, j)])), ...done?.(j) })),
    };
  };
  const workouts = Array.from({ length: count }, (_, n) => {
    const startedAt = now - (count - n) * DAY;
    return {
      id: `w${n}`,
      title: n % 7 === 0 ? '' : `Workout ${n}`,
      status: 'completed',
      startedAt,
      endedAt: n % 50 === 3 ? null : startedAt + 3_600_000,
      ...(n % 2 === 0 ? { templateId: n % 10 === 0 ? 'deleted' : 't0' } : {}),
      idempotencyKey: `w${n}`,
      exercises: Array.from({ length: 5 }, (_, i) =>
        exercise(`w${n}e${i}`, n * 5 + i, (j) => {
          const completed = !(n % 9 === 2 && j === 3);
          return { completed, completedAt: completed ? startedAt + (i * 4 + j + 1) * 120_000 : null, performance: { metrics: [{ id: 'duration', value: 84, facets: [{ id: 'personal_best_rank', value: 2 }] }] } };
        }),
      ),
    };
  });
  const templates = Array.from({ length: Math.min(count, 12) }, (_, n) => ({ id: `t${n}`, title: `Template ${n}`, updatedAt: now - n * DAY, exercises: Array.from({ length: 5 }, (_, i) => exercise(`t${n}e${i}`, n * 5 + i, null)) }));
  return { account, workouts, templates, routines: [], exercises: [], foodLog: [], meals: [], weights: [] } as unknown as OldAccount;
}
