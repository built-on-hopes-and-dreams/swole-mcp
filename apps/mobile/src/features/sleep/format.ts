/**
 * How sleep figures read (S-2, S-4): durations as "7 h 25 min", clock times as HH:MM (the night's own
 * local time), each vital in its unit, comparisons in plain words against the user's own normal.
 * Sleep stays visible with hide numbers (lifestyle 2.6).
 */
import { SLEEP, type Baseline } from '@swole/shared';
import { clockText } from '../lifestyle/time';

/** "7 h 25 min", "45 min". */
export function durationText(s: number): string {
  const min = Math.round(s / 60);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

export const verdictText = (v: Baseline['verdict']) => (v === 'within' ? 'within your normal' : v === 'lower' ? 'lower than your normal' : 'higher than your normal');

export const SIGNAL_LABEL: Record<string, string> = {
  total_sleep: 'Sleep',
  min_hr_5m: 'Lowest heart rate',
  hrv_rmssd: 'HRV',
  respiratory_rate: 'Breathing rate',
  spo2_avg: 'Blood oxygen',
  spo2_min: 'Lowest blood oxygen',
  skin_temp_delta: 'Skin temperature change',
};

/** A vital's value in its unit (SLEEP_VITALS): bpm, ms, breaths a minute, % for SpO2, °C change for skin temperature (K and °C steps are equal). */
export function vitalText(id: string, v: number): string {
  switch (id) {
    case 'min_hr_5m':
      return `${Math.round(v)} bpm`;
    case 'hrv_rmssd':
      return `${Math.round(v)} ms`;
    case 'respiratory_rate':
      return `${Math.round(v * 10) / 10} a min`;
    case 'spo2_avg':
    case 'spo2_min':
      return `${Math.round(v * 1000) / 10}%`;
    case 'skin_temp_delta':
      return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 10) / 10)} °C`;
    case 'total_sleep':
      return durationText(v);
    default:
      return String(v);
  }
}

/** A recovery signal in plain words (S-4): "HRV this week lower than your normal (52 ms vs 61 ms)". */
export function recoveryText(b: Baseline): string {
  return `${SIGNAL_LABEL[b.signal] ?? b.signal} this week ${verdictText(b.verdict)} (${vitalText(b.signal, b.weekMean)} vs ${vitalText(b.signal, b.baselineMean)})`;
}

/** A clock difference in minutes as "1 h 10 min later" / "25 min earlier". */
export function shiftText(min: number): string {
  const a = Math.abs(Math.round(min));
  const text = a >= 60 ? `${Math.floor(a / 60)} h ${String(a % 60).padStart(2, '0')} min` : `${a} min`;
  return min === 0 ? 'no difference' : `${text} ${min > 0 ? 'later' : 'earlier'}`;
}

export const TAG_LABEL: Record<string, string> = {
  late_caffeine: 'Late caffeine',
  alcohol: 'Alcohol',
  late_meal: 'Late meal',
  late_training: 'Late training',
  stress: 'Stress',
  illness: 'Illness',
  travel: 'Travel',
  screens: 'Screens in bed',
};

/** Each automatic tag's rule, shown on the tag (2.8). */
const hours = (ms: number) => `${ms / 3_600_000} h`;
export const TAG_RULE: Record<string, string> = {
  late_caffeine: `Caffeine logged within ${hours(SLEEP.tagCaffeineMs)} before you fell asleep.`,
  alcohol: `Alcohol logged within ${hours(SLEEP.tagAlcoholMs)} before you fell asleep.`,
  late_meal: `Food logged within ${hours(SLEEP.tagMealMs)} before you fell asleep.`,
  late_training: `A workout ended within ${hours(SLEEP.tagTrainingMs)} before you fell asleep.`,
};

export const METRIC_NAME: Record<string, string> = { totalSleepS: 'total sleep', latencyS: 'time to fall asleep', efficiency: 'efficiency', hrv: 'HRV' };

/** A tag comparison in plain words with counts (S-5): "On average, on those nights: 34 min less total sleep (9 nights vs 21)". */
export function comparisonText(c: { tag: string; metric: string; difference: number; tagged: number; untagged: number }): string {
  const what = METRIC_NAME[c.metric] ?? c.metric;
  const d = c.difference;
  const amount =
    c.metric === 'efficiency' ? `${Math.abs(Math.round(d * 1000) / 10)} points` : c.metric === 'hrv' ? `${Math.abs(Math.round(d))} ms` : durationText(Math.abs(d));
  const dir = d === 0 ? 'the same' : `${amount} ${d > 0 ? 'more' : 'less'}`;
  return `${TAG_LABEL[c.tag] ?? c.tag}: on average, on those nights, ${dir} ${what} (${c.tagged} nights vs ${c.untagged})`;
}

export { clockText };

/** What 1 to 5 of a check-in is called. */
export const RESTED = ['Exhausted', 'Tired', 'OK', 'Rested', 'Fresh'];
export const QUALITY = ['Very poor', 'Poor', 'Fair', 'Good', 'Very good'];
