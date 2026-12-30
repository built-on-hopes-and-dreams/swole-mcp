/**
 * Weight trend and rate (lifestyle B-1, 2.6). One weigh-in per day counts: the day's first (2.14).
 * The trend is an EWMA of those values with α adjusted for gaps, so a week away moves it as far as
 * a week of daily weigh-ins would. The rate is the slope of a least-squares line through the day
 * values of the rate window, with a Student-t interval, since two weeks of noisy weigh-ins can't pin
 * it down closely. Pure: rows in, figures out; nothing is stored.
 */
import { dayNumber, type DateKey } from '../calendar.ts';
import { BODY } from '../lifestyle-constants.ts';
import { fitLine, tMultiplier } from '../stats.ts';

/** A civil date `YYYY-MM-DD`. */
export type Day = DateKey;

export interface WeighInPoint {
  day: Day;
  /** The instant, ISO (orders weigh-ins within a day). */
  at: string;
  massKg: number;
}

export interface DayWeight {
  day: Day;
  massKg: number;
}

/** Each day's first weigh-in (2.14 "per-day weight"), in day order. */
export function dailyWeights(points: readonly WeighInPoint[]): DayWeight[] {
  const first = new Map<Day, WeighInPoint>();
  for (const p of points) {
    const cur = first.get(p.day);
    if (!cur || Date.parse(p.at) < Date.parse(cur.at)) first.set(p.day, p);
  }
  return [...first.values()].sort((a, b) => a.day.localeCompare(b.day)).map((p) => ({ day: p.day, massKg: p.massKg }));
}

export interface TrendPoint {
  day: Day;
  massKg: number;
  trendKg: number;
}

/** The smoothed trend at each weigh-in day: α_eff = 1 − (1 − α)^days since the last weigh-in. */
export function weightTrend(days: readonly DayWeight[], alpha: number = BODY.trendAlpha): TrendPoint[] {
  const out: TrendPoint[] = [];
  let prev: { n: number; t: number } | null = null;
  for (const d of days) {
    const n = dayNumber(d.day);
    const t: number = prev ? prev.t + (1 - (1 - alpha) ** (n - prev.n)) * (d.massKg - prev.t) : d.massKg;
    out.push({ day: d.day, massKg: d.massKg, trendKg: t });
    prev = { n, t };
  }
  return out;
}

export interface WeightRate {
  /** kg per week (negative: losing). */
  kgPerWeek: number;
  /** The interval's ends, kg per week, at BODY.rateInterval coverage. */
  lowKgPerWeek: number;
  highKgPerWeek: number;
  /** Weigh-in days used. */
  days: number;
  windowDays: number;
}

/**
 * The rate over the `windowDays` ending on `endDay` (inclusive), or null with fewer than
 * BODY.rateMinDays weigh-in days in it.
 */
export function weightRate(days: readonly DayWeight[], endDay: Day, windowDays: number = BODY.defaultRateWindow): WeightRate | null {
  const end = dayNumber(endDay);
  const pts = days.map((d) => ({ x: dayNumber(d.day), y: d.massKg })).filter((p) => p.x <= end && p.x > end - windowDays);
  if (pts.length < BODY.rateMinDays) return null;
  const fit = fitLine(pts);
  const half = tMultiplier(BODY.rateInterval, fit.n - 2) * fit.slopeSe * 7;
  const kgPerWeek = fit.slope * 7;
  return { kgPerWeek, lowKgPerWeek: kgPerWeek - half, highKgPerWeek: kgPerWeek + half, days: pts.length, windowDays };
}

/** Which way the weight is going: down or up when the rate's whole interval is on that side of zero, else steady. */
export const rateDirection = (r: WeightRate): 'down' | 'steady' | 'up' => (r.highKgPerWeek < 0 ? 'down' : r.lowKgPerWeek > 0 ? 'up' : 'steady');

/** Change of the trend since a day (a range's or a phase's start): latest trend − the trend at the first weigh-in from that day on; null with fewer than two. One rule, so it is the same in every range that holds the day. */
export function trendChange(trend: readonly TrendPoint[], fromDay: Day): number | null {
  const before = trend.find((t) => t.day >= fromDay);
  const last = trend[trend.length - 1];
  return before && last && before !== last ? last.trendKg - before.trendKg : null;
}

/** The latest weigh-in at or before an instant (B-5: a workout's body weight). */
export function weightAt<T extends { at: string }>(points: readonly T[], at: string): T | null {
  const t = Date.parse(at);
  let best: T | null = null;
  for (const p of points) if (Date.parse(p.at) <= t && (!best || Date.parse(p.at) > Date.parse(best.at))) best = p;
  return best;
}

/** Lean and fat mass from a weight and a body-fat fraction of the same day (B-3, derived, never stored). */
export function composition(massKg: number, fatFraction: number): { leanKg: number; fatKg: number } {
  return { leanKg: massKg * (1 - fatFraction), fatKg: massKg * fatFraction };
}

/** Relative strength (B-5): e1RM ÷ the body weight at that workout. */
export const relativeStrength = (e1rmKg: number, bodyMassKg: number): number => e1rmKg / bodyMassKg;
