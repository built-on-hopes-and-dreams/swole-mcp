/**
 * Expenditure from the log (lifestyle D-7, 2.6). Over a rolling window, a least-squares line of each
 * day's first weigh-in on day number gives the weight change rate; expenditure = mean logged intake
 * on complete days − rate × energy per kg. It is "expenditure in terms of your log": a steady
 * under-report lowers it by the same amount, which is exactly what targets met in logged calories
 * need. Reported with an interval from the line's standard error (Student t). Swole never changes a
 * target from it; the app offers "update target to match".
 */
import { ENERGY } from '../lifestyle-constants.ts';
import { fitLine, mean, tMultiplier } from '../stats.ts';
import { addDays, dayNumber } from '../calendar.ts';
import type { Day, DayWeight } from '../body/trend.ts';

export interface IntakeDay {
  day: Day;
  energyJ: number;
  /** Complete (ticked, or a fasting day): only these count. */
  complete: boolean;
}

export interface Expenditure {
  energyJ: number;
  lowJ: number;
  highJ: number;
  completeDays: number;
  weighInDays: number;
  /** kg/day from the line. */
  slopeKgPerDay: number;
}

export type ExpenditureResult = { ok: true; value: Expenditure } | { ok: false; completeDays: number; weighInDays: number; needs: { completeDays: number; weighInDays: number } };

/** The estimate for the window ending on `endDay` (inclusive). */
export function expenditure(intake: readonly IntakeDay[], weights: readonly DayWeight[], endDay: Day, windowDays: number = ENERGY.expenditureWindowDays): ExpenditureResult {
  const from = addDays(endDay, -(windowDays - 1));
  const inWindow = (d: Day) => d >= from && d <= endDay;
  const complete = intake.filter((d) => d.complete && inWindow(d.day));
  const w = weights.filter((d) => inWindow(d.day));
  const needs = { completeDays: ENERGY.expenditureMinCompleteDays, weighInDays: ENERGY.expenditureMinWeighInDays };
  if (complete.length < needs.completeDays || w.length < needs.weighInDays) return { ok: false, completeDays: complete.length, weighInDays: w.length, needs };
  const fit = fitLine(w.map((d) => ({ x: dayNumber(d.day), y: d.massKg })));
  const energyJ = mean(complete.map((d) => d.energyJ)) - fit.slope * ENERGY.perKgJ;
  const half = tMultiplier(ENERGY.expenditureInterval, fit.n - 2) * fit.slopeSe * ENERGY.perKgJ;
  return { ok: true, value: { energyJ, lowJ: energyJ - half, highJ: energyJ + half, completeDays: complete.length, weighInDays: w.length, slopeKgPerDay: fit.slope } };
}
