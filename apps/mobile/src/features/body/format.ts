/**
 * How body figures read (X-9 units, X-6 hide numbers). Weight in the user's body-mass unit, tape in
 * their body-length unit. Hide numbers hides body weight, the rate in kg (its direction stays), lean
 * and fat mass and body fat % (lifestyle 2.6); tape measurements stay.
 */
import { MEASUREMENT_SITES, formatSI, localDay, offsetOf, rateDirection, type ResolvedUnits, type WeightRate } from '@swole/shared';
import { HIDDEN } from '../diet/format';

export { HIDDEN };

export const weightText = (units: ResolvedUnits, kg: number, hide: boolean) => (hide ? HIDDEN : formatSI(units.body_mass, kg));

export const lengthText = (units: ResolvedUnits, m: number) => formatSI(units.body_length, m);

export const percentText = (fraction: number, hide: boolean) => (hide ? HIDDEN : `${Math.round(fraction * 1000) / 10}%`);

const signed = (units: ResolvedUnits, kg: number) => `${kg < 0 ? '−' : kg > 0 ? '+' : ''}${formatSI(units.body_mass, Math.abs(kg))}`;

/** "losing", "steady", "gaining": the rate's whole range decides (rateDirection). */
export const directionWord = (r: WeightRate) => ({ down: 'losing', steady: 'steady', up: 'gaining' })[rateDirection(r)];

/** The weekly rate with its range (B-1: two weeks of noisy weigh-ins can't pin it down closely). */
export function rateText(units: ResolvedUnits, r: WeightRate, hide: boolean): { value: string; range: string } {
  if (hide) return { value: directionWord(r), range: `over ${r.windowDays} days` };
  return { value: `${signed(units, r.kgPerWeek)} a week`, range: `likely ${signed(units, r.lowKgPerWeek)} to ${signed(units, r.highKgPerWeek)} (${r.days} weigh-in days in ${r.windowDays})` };
}

/** A change in weight, signed ("−1.8 kg"), or its direction when numbers are hidden. */
export const changeText = (units: ResolvedUnits, kg: number, hide: boolean) => (hide ? (kg < 0 ? 'down' : kg > 0 ? 'up' : 'no change') : signed(units, kg));

/** A tape site's name with its side and pose ("Upper arm, left, flexed"). */
export function siteLabel(t: { siteId: string; side: string; pose: string }): string {
  const site = MEASUREMENT_SITES.find((s) => s.id === t.siteId);
  return [site?.label ?? t.siteId, t.side !== 'none' ? t.side : null, t.pose !== 'none' ? t.pose : null].filter(Boolean).join(', ');
}

/** One key per series of tape readings: a site at a side and pose. */
export const seriesKey = (t: { siteId: string; side: string; pose: string }) => `${t.siteId}:${t.side}:${t.pose}`;

export const METHOD_LABEL: Record<string, string> = { scale: 'Scale', bia: 'BIA', dexa: 'DEXA', calipers: 'Calipers', navy: 'Navy estimate', estimate: 'Estimate' };

/** The local day of an instant written with its offset (lifestyle 2.3). */
export const dayOfAt = (at: string) => localDay(at, offsetOf(at));
