/**
 * How body figures read (X-9 units, X-6 hide numbers). Weight in the user's body-mass unit, tape in
 * their body-length unit. Hide numbers hides body weight, the rate in kg (its direction stays), lean
 * and fat mass and body fat % (lifestyle 2.6); tape measurements stay.
 */
import { formatSI, measurementKind, measurementUnit, localDay, offsetOf, rateDirection, type ResolvedUnits, type WeightRate } from '@swole/shared';
import { HIDDEN } from '../diet/format';

export { HIDDEN };

/** A weight. `typed`: a weigh-in as the user put it in, not a trend or a worked-out mass. */
export const weightText = (units: ResolvedUnits, kg: number, hide: boolean, typed = false) => (hide ? HIDDEN : formatSI(units.body_mass, kg, typed));

/** A measurement's value in the unit it is read in (a height in inches: "5 ft 10 in"); hide numbers hides the weight. */
export const measurementText = (units: ResolvedUnits, kind: string, value: number, hide: boolean) => (hide && kind === 'weight' ? HIDDEN : formatSI(measurementUnit(kind, units), value, true));

/** How far a measurement moved, signed, in its quantity's plain unit ("+0.5 in"). */
export const movedText = (units: ResolvedUnits, kind: string, by: number) => `${by < 0 ? '−' : '+'}${formatSI(units[measurementKind(kind).quantity], Math.abs(by))}`;

export const percentText = (fraction: number, hide: boolean) => (hide ? HIDDEN : `${Math.round(fraction * 1000) / 10}%`);

/** With its sign, unless what shows is a plain 0. */
const signed = (units: ResolvedUnits, kg: number) => {
  const text = formatSI(units.body_mass, Math.abs(kg));
  return text === formatSI(units.body_mass, 0) ? text : `${kg < 0 ? '−' : '+'}${text}`;
};

/** "losing", "steady", "gaining": the rate's whole range decides (rateDirection). */
export const directionWord = (r: WeightRate) => ({ down: 'losing', steady: 'steady', up: 'gaining' })[rateDirection(r)];

/** The weekly rate with its range (B-1: two weeks of noisy weigh-ins can't pin it down closely), left out when both ends read the same. */
export function rateText(units: ResolvedUnits, r: WeightRate, hide: boolean): { value: string; range: string | null } {
  if (hide) return { value: directionWord(r), range: null };
  const [low, high] = [signed(units, r.lowKgPerWeek), signed(units, r.highKgPerWeek)];
  return { value: signed(units, r.kgPerWeek), range: low === high ? null : `Likely between ${low} and ${high} a week` };
}

/** A change in weight, signed ("−1.8 kg"), or its direction when numbers are hidden. */
export const changeText = (units: ResolvedUnits, kg: number, hide: boolean) => (hide ? (kg < 0 ? 'down' : kg > 0 ? 'up' : 'no change') : signed(units, kg));

/** A measurement's name with its side and pose ("Upper arm, left, flexed"). */
export function siteLabel(t: { kind: string; side: string; pose: string }): string {
  return [measurementKind(t.kind).label, t.side !== 'none' ? t.side : null, t.pose !== 'none' ? t.pose : null].filter(Boolean).join(', ');
}

/** One key per series of readings: a kind at a side and pose. */
export const seriesKey = (t: { kind: string; side: string; pose: string }) => `${t.kind}:${t.side}:${t.pose}`;

export const METHOD_LABEL: Record<string, string> = { scale: 'Scale', bia: 'BIA', dexa: 'DEXA', calipers: 'Calipers', navy: 'Navy estimate', estimate: 'Estimate' };

/** The local day of an instant written with its offset (lifestyle 2.3). */
export const dayOfAt = (at: string) => localDay(at, offsetOf(at));
