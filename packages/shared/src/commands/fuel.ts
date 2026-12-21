/**
 * Fuel and rest around a workout (lifestyle D-10, S-6, 2.9 "Training tie-ins"): the night before
 * (total sleep, efficiency, HRV against the user's normal), the food in the DIET.recapBeforeMs before
 * the start and the DIET.recapAfterMs after the end (energy, protein, carbohydrate, with how many
 * entries had no value), and the body weight the workout uses (the latest weigh-in at or before its
 * start, finish_workout's rule). Read-only and computed at read time from the same rows and functions
 * list_sleep and get_day use; nothing is stored. Takes times, not a workout id, so the running
 * workout on the phone, a finished one and an agent's question about one all read alike.
 */
import { z } from 'zod';
import { canonicalInstant, compareInstants, offsetOf } from '../db/time.ts';
import { localDay } from '../diet/day.ts';
import { totals } from '../diet/totals.ts';
import { DIET } from '../lifestyle-constants.ts';
import type { BaseTx } from '../db/tx.ts';
import { isoTime, latestWeighIn } from './data.ts';
import { CommandError, defineCommand } from './define.ts';
import { entryNutrients, revisionsFor } from './lifestyle-data.ts';
import { listSleep } from './sleep.ts';

const windowOut = z.object({
  fromAt: z.string(),
  toAt: z.string(),
  entries: z.number().describe('Food entries in the window.'),
  energyJ: z.number(),
  proteinG: z.number(),
  carbohydrateG: z.number(),
  missing: z.object({ energyJ: z.number(), proteinG: z.number(), carbohydrateG: z.number() }).describe('Entries with no value for each (the totals are then "at least").'),
});

/** The food logged between two instants (inclusive), totalled. */
async function foodWindow(tx: BaseTx, fromAt: string, toAt: string): Promise<z.infer<typeof windowOut>> {
  const entries = await tx.aggregates('food_entry', { at: { gte: canonicalInstant(fromAt), lte: canonicalInstant(toAt) } }, [['at', 'asc'], ['id', 'asc']]);
  const revs = await revisionsFor(tx, entries.flatMap((e) => (e.food ? [e.food] : [])));
  const t = totals(entries.map((e) => entryNutrients(e, revs)));
  return {
    fromAt,
    toAt,
    entries: entries.length,
    energyJ: t.energy_j.total,
    proteinG: t.protein_g.total,
    carbohydrateG: t.carbohydrate_g.total,
    missing: { energyJ: t.energy_j.missing, proteinG: t.protein_g.missing, carbohydrateG: t.carbohydrate_g.missing },
  };
}

const shiftedIso = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

export const getWorkoutFuel = defineCommand({
  name: 'get_workout_fuel',
  title: 'Get fuel and rest around a workout',
  description: `Around a workout (its start, and its end once finished): the night before (the main sleep ending on the start's day, from the preferred source: total sleep, efficiency, HRV with the user's normal), the food logged in the ${DIET.recapBeforeMs / 3_600_000} h before the start and, once ended, the ${DIET.recapAfterMs / 3_600_000} h after the end (energy, protein, carbohydrate, with how many entries had no value), and the body weight the workout uses (the latest weigh-in at or before the start). Absent figures are absent, never zero.`,
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read:health'],
  input: z.strictObject({
    startedAt: isoTime.describe('The workout’s start, with the offset where it happened.'),
    endedAt: isoTime.nullable().describe('Its end, or null while it runs.'),
  }),
  output: z.object({
    night: z
      .object({
        day: z.string(),
        sourceId: z.string(),
        totalSleepS: z.number().nullable(),
        efficiency: z.number().nullable(),
        hrvMs: z.number().nullable(),
        hrvVsNormal: z.enum(['lower', 'within', 'higher']).nullable().describe('The 7-night HRV mean against the source’s 60-night normal (±1 SD); null until there are enough nights.'),
      })
      .nullable(),
    before: windowOut,
    after: windowOut.nullable().describe('Null while the workout runs.'),
    bodyMassKg: z.number().nullable(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    if (input.endedAt && compareInstants(input.endedAt, input.startedAt) < 0) throw new CommandError('invalid', 'endedAt is before startedAt', { path: ['endedAt'] });
    const day = localDay(input.startedAt, offsetOf(input.startedAt));
    const sleep = await listSleep.run({ fromDay: day, toDay: day }, tx);
    type Night = { day: string; isMain: boolean; shown: boolean; sourceId: string; metrics: { totalSleepS: number | null; efficiency: number | null }; vitals: { vitalId: string; value: number }[] };
    const main = (sleep.nights as Night[]).find((n) => n.isMain && n.shown && n.day === day) ?? null;
    type Bl = { signal: string; sourceId: string; verdict: 'lower' | 'within' | 'higher' };
    const hrv = main?.vitals.find((v) => v.vitalId === 'hrv_rmssd')?.value ?? null;
    const normal = main ? (sleep.baselines as Bl[]).find((b) => b.signal === 'hrv_rmssd' && b.sourceId === main.sourceId) : undefined;
    const [before, after, weighIn] = await Promise.all([
      foodWindow(tx, shiftedIso(input.startedAt, -DIET.recapBeforeMs), input.startedAt),
      input.endedAt ? foodWindow(tx, input.endedAt, shiftedIso(input.endedAt, DIET.recapAfterMs)) : Promise.resolve(null),
      latestWeighIn(tx, canonicalInstant(input.startedAt)),
    ]);
    return {
      night: main ? { day, sourceId: main.sourceId, totalSleepS: main.metrics.totalSleepS, efficiency: main.metrics.efficiency, hrvMs: hrv, hrvVsNormal: hrv != null ? (normal?.verdict ?? null) : null } : null,
      before,
      after,
      bodyMassKg: weighIn?.massKg ?? null,
    };
  },
});

export const FUEL_COMMANDS = [getWorkoutFuel];
