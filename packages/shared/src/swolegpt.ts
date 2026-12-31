/**
 * Bringing a SwoleGPT account over (docs/features/swolegpt-import.md, ADR 0097): what the app and the API
 * say to each other. The import is worked out and saved on the server; the app shows it and asks.
 */
import { z } from 'zod';
import { dateKeySchema, timeZoneSchema } from './calendar.ts';
import { progressionSchema } from './progression.ts';

/**
 * GET /v1/swolegpt/access: what this person may do, which only the server knows (ADR 0117). `none`: the app shows
 * nothing of the import. `undo`: they are not let in (any more), but something they brought over can be taken back.
 */
export const SWOLEGPT_ACCESS = ['none', 'undo', 'open'] as const;
export const swoleGptAccessSchema = z.object({ access: z.enum(SWOLEGPT_ACCESS) });
export type SwoleGptAccess = z.infer<typeof swoleGptAccessSchema>['access'];
/** The code every other door refuses with, to someone it isn't open to. */
export const SWOLEGPT_CLOSED = 'swolegpt_closed';
/** Where SwoleGPT's sign-in comes back to: a page of the API that hands over to the app at the link. */
export const SWOLEGPT_RETURN_PATH = 'swolegpt/return';
export const SWOLEGPT_APP_LINK = `swole://${SWOLEGPT_RETURN_PATH}`;

/** SwoleGPT's four meals. */
export const SWOLEGPT_MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const;
export type SwoleGptMeal = (typeof SWOLEGPT_MEALS)[number];

/** POST /v1/swolegpt/start → the address to sign in at. */
export const swoleGptStartSchema = z.strictObject({ timeZone: timeZoneSchema });
export const swoleGptStartedSchema = z.object({ url: z.url() });

/** POST /v1/swolegpt/finish: what SwoleGPT's sign-in came back with. */
export const swoleGptFinishSchema = z.strictObject({ state: z.string().min(1).max(200), code: z.string().min(1).max(4000) });

/** PUT /v1/swolegpt/meals: where each old meal goes that Swole no longer has. */
export const swoleGptMealsSchema = z.strictObject({ meals: z.partialRecord(z.enum(SWOLEGPT_MEALS), z.uuid()) });

const both = z.enum(['both', 'swole']);
/** POST /v1/swolegpt/save. `review` names what was looked at; anything else is refused. */
export const swoleGptSaveSchema = z.strictObject({
  review: z.string().min(1),
  /** Each workout done in both apps at one time: keep both, or only Swole's. */
  overlaps: z.record(z.uuid(), both),
  /** Each day with food in both apps. */
  foodDays: z.record(dateKeySchema, both),
  /** The progression rules switched on. */
  offers: z.array(z.string()),
  /** Whether warm-ups and cool-downs count in Swole, as they did in SwoleGPT. */
  countAll: z.boolean(),
});
export type SwoleGptSave = z.infer<typeof swoleGptSaveSchema>;

const span = z.object({ name: z.string(), startedAt: z.string(), endedAt: z.string().nullable() });
const amounts = z.object({ workouts: z.number(), templates: z.number(), routines: z.number(), exercises: z.number(), foods: z.number(), entries: z.number(), weights: z.number() });
export type SwoleGptAmounts = z.infer<typeof amounts>;
const ruleCount = z.object({ rule: z.string(), title: z.string(), count: z.number() });
export type SwoleGptRule = z.infer<typeof ruleCount>;

const reviewSchema = z.object({
  id: z.string(),
  adds: amounts,
  /** The first and last day with something of theirs. */
  from: dateKeySchema.nullable(),
  to: dateKeySchema.nullable(),
  changed: z.array(ruleCount),
  left: z.array(ruleCount),
  overlaps: z.array(z.object({ id: z.string(), old: span, swole: span })),
  foodDays: z.array(z.object({ day: dateKeySchema, old: z.number(), swole: z.number() })),
  offers: z.array(
    z.object({
      id: z.string(),
      exerciseId: z.string(),
      exercise: z.string(),
      template: z.string(),
      was: z.string(),
      /** Null: Swole has no rule like it, or the exercise has a rule in Swole already. */
      rule: progressionSchema.nullable(),
      why: z.enum(['none', 'has_rule', 'without_deload']).nullable(),
      metrics: z.array(z.string()),
    }),
  ),
  /** Whether warm-ups and cool-downs count in Swole now. */
  countsAll: z.boolean(),
});
export type SwoleGptReview = z.infer<typeof reviewSchema>;

/** GET /v1/swolegpt: where the person's import is. */
export const swoleGptViewSchema = z.discriminatedUnion('state', [
  /** Nothing open. `needs`: what has to be done in Swole first. */
  z.object({ state: z.literal('start'), needs: z.enum(['setup', 'consent']).nullable(), timeZone: z.string().nullable(), zones: z.array(z.string()) }),
  /** Meals of theirs that Swole no longer has: they pick where the food goes, then the review. */
  z.object({ state: z.literal('meals'), missing: z.array(z.enum(SWOLEGPT_MEALS)), slots: z.array(z.object({ id: z.string(), name: z.string() })) }),
  z.object({ state: z.literal('review'), review: reviewSchema, failure: z.string().nullable() }),
  /** A record no SwoleGPT could have saved: nothing can be imported until it is put right there. */
  z.object({ state: z.literal('refused'), problems: z.array(z.object({ path: z.string(), message: z.string() })), more: z.number() }),
  z.object({ state: z.literal('saving') }),
  /** `failure`: an undo that didn't go through. The zone and the zones are for bringing over what came since. */
  z.object({ state: z.literal('saved'), adds: amounts, savedAt: z.string(), failure: z.string().nullable(), timeZone: z.string(), zones: z.array(z.string()) }),
]);
export type SwoleGptView = z.infer<typeof swoleGptViewSchema>;

/** GET /v1/swolegpt/changes?rule=&from=: each place a rule was used, a page at a time. */
export const swoleGptChangesSchema = z.object({
  changes: z.array(z.object({ what: z.string(), where: z.string(), was: z.string(), now: z.string().nullable() })),
  next: z.number().nullable(),
});
export type SwoleGptChanges = z.infer<typeof swoleGptChangesSchema>;
