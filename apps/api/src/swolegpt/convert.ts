/**
 * A SwoleGPT account as Swole's own things (docs/features/swolegpt-import.md, ADR 0097). It reads nothing and writes
 * nothing: the same account and setting always give the same answer, so what the person reviews is what gets saved.
 *
 * Every record any version of SwoleGPT could save (input.ts) has one outcome here, and each value that changed or stayed
 * behind is in `changes`. A record none of them could have written gives `problems` instead, and nothing is converted.
 */
import type { BodyMeasurement, CustomExercise, Food, FoodEntry, Routine, Template, Workout } from '@swole/shared';
import type { z } from 'zod';
import { Run, atOnce, type Change, type Origin, type Problem, type Setting, type Steps } from './common.js';
import { Exercises, isDraft } from './exercises.js';
import { foodsOf, weightsOf } from './food.js';
import { accountSchema, type OldAccount } from './input.js';
import { routinesOf, templatesOf, workoutsOf, type Offer } from './training.js';

export interface Converted {
  exercises: CustomExercise[];
  templates: Template[];
  routines: Routine[];
  workouts: Workout[];
  foods: Food[];
  entries: FoodEntry[];
  weights: BodyMeasurement[];
  /** Ids to save as archived: deleted exercises and templates that something still points at. */
  archived: string[];
  /** Progression rules the person can switch on. */
  offers: Offer[];
  changes: Change[];
  origins: Origin[];
}

/** What is wrong, down to the field: of a record that fits none of its shapes, the shape it is nearest to (never a draft: that is a shape of its own). */
function problemsOf(issues: readonly z.core.$ZodIssue[], at: readonly PropertyKey[] = []): Problem[] {
  return issues.flatMap((i) => {
    const path = [...at, ...i.path];
    if (i.code !== 'invalid_union' || i.errors.length === 0) return [{ path: path.join('.'), message: i.message }];
    const shapes = path.length === 2 ? i.errors.slice(1) : i.errors;
    return problemsOf(shapes.reduce((a, b) => (b.length < a.length ? b : a)), path);
  });
}

const KINDS = { workouts: 'workout', templates: 'template', routines: 'routine', exercises: 'exercise', foodLog: 'food entry', meals: 'meal', weights: 'weight' } as const satisfies Record<Exclude<keyof OldAccount, 'account'>, Change['kind']>;

type Conversion = { ok: true; made: Converted } | { ok: false; problems: Problem[] };
export const convert = (input: unknown, to: Setting): Conversion => atOnce(converting(input, to));

/** The conversion, in steps. */
export function* converting(input: unknown, to: Setting): Steps<Conversion> {
  const read = accountSchema.safeParse(input);
  if (!read.success) return { ok: false, problems: problemsOf(read.error.issues) };
  yield;
  const account = read.data;
  const run = new Run(account.account, to);

  const problems: Problem[] = [];
  for (const [list, kind] of Object.entries(KINDS) as [keyof typeof KINDS, Change['kind']][]) {
    const seen = new Set<string>();
    account[list].forEach((r, i) => {
      if (seen.has(r.id)) problems.push({ path: `${list}.${i}.id`, message: `two ${kind} records have the same id` });
      seen.add(r.id);
      if (isDraft(r)) run.on(kind, r.id)('draft', '', kind, null);
    });
  }
  if (problems.length) return { ok: false, problems };

  const exercises = new Exercises(run, account);
  const weights = weightsOf(run, account);
  const templates = templatesOf(run, account, exercises);
  const routines = routinesOf(run, account, templates);
  const workouts = yield* workoutsOf(run, account, exercises, { templates: templates.ids, routines: routines.ids }, weights);
  const { foods, entries } = yield* foodsOf(run, account);
  return {
    ok: true,
    made: {
      exercises: exercises.own,
      templates: [...templates.templates, ...routines.placeholders],
      routines: routines.routines,
      workouts,
      foods,
      entries,
      weights,
      archived: [...exercises.archived, ...routines.placeholders.map((t) => t.id)],
      offers: templates.offers,
      changes: run.changes,
      origins: run.origins,
    },
  };
}
