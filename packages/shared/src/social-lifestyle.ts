/**
 * The diet, sleep and body summaries friends see (lifestyle 2.12, X-7), computed at read time from the
 * owner's rows (app.social_lifestyle_rows, which applies the one access rule) by the same functions
 * the owner's own screens and commands use: never foods, single nights or weigh-ins.
 */
import type { FoodEntry, FoodRevision, SleepSession } from './db/lifestyle-aggregates.ts';
import type { WeighIn } from './db/aggregates.ts';
import { addDays } from './calendar.ts';
import { localDay } from './diet/day.ts';
import { offsetOf } from './db/time.ts';
import { totals } from './diet/totals.ts';
import { entryNutrients } from './commands/lifestyle-data.ts';
import { averageSleep, dailyTotals, regularity, sleepBlockOf } from './sleep/metrics.ts';
import { dailyWeights, rateDirection, weightRate } from './body/trend.ts';
import { preferredWeighIns, type SourceRank } from './sources.ts';
import type { BodySummary, DietSummary, SleepSummary } from './social.ts';

const dayOf = (iso: string) => localDay(iso, offsetOf(iso));
/** The window of `days` days ending on `endDay`, inclusive. */
export const summaryWindow = (endDay: string, days: number) => ({ since: addDays(endDay, -(days - 1)), until: endDay });

export function friendDietSummary(entries: readonly FoodEntry[], revisions: ReadonlyMap<string, FoodRevision>, endDay: string, days: number): DietSummary {
  const { since, until } = summaryWindow(endDay, days);
  const byDay = new Map<string, FoodEntry[]>();
  for (const e of entries) {
    const d = dayOf(e.at);
    if (d >= since && d <= until) (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(e);
  }
  const protein = [...byDay.values()].map((es) => totals(es.map((e) => entryNutrients(e, revisions))).protein_g);
  return {
    days,
    daysLogged: byDay.size,
    proteinAvgG: protein.length ? protein.reduce((a, p) => a + p.total, 0) / protein.length : null,
    proteinAtLeast: protein.some((p) => p.missing > 0),
  };
}

export function friendSleepSummary(sessions: readonly SleepSession[], manualSources: ReadonlySet<string>, endDay: string, days: number): SleepSummary {
  const { since, until } = summaryWindow(endDay, days);
  const blocks = sessions.map((s) => sleepBlockOf(s, manualSources)).filter((b) => b.day >= since && b.day <= until);
  const perDay = dailyTotals(blocks);
  return {
    days,
    nights: perDay.length,
    avgTotalSleepS: averageSleep(perDay, endDay, days)?.meanS ?? null,
    upTo: perDay.some((t) => t.upTo),
    midpointSdMin: regularity(blocks)?.midpointSdMin ?? null,
  };
}

export function friendBodySummary(weighIns: readonly WeighIn[], o: { rank: SourceRank; endDay: string; windowDays: number; hideNumbers: boolean }): BodySummary {
  const shown = preferredWeighIns(weighIns, o.rank).shown;
  const days = dailyWeights(shown.map((w) => ({ day: dayOf(w.at), at: w.at, massKg: w.massKg })));
  const rate = weightRate(days, o.endDay, o.windowDays);
  const { since } = summaryWindow(o.endDay, o.windowDays);
  return {
    windowDays: o.windowDays,
    weighInDays: days.filter((d) => d.day >= since && d.day <= o.endDay).length,
    direction: rate ? rateDirection(rate) : null,
    rateKgPerWeek: rate && !o.hideNumbers ? rate.kgPerWeek : null,
  };
}
