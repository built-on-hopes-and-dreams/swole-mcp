import { MEDALS, UNITS, formatSI, fromSI, perfMetric, recordAchievements, type Medal, type MedalRecord, type PerfRank, type WorkoutRecord, type ResolvedUnits, type UnitId, type WorkoutExercise } from '@swole/shared';
import { unitFor } from '../workout/format';

type Display = { display?: WorkoutExercise['display'] };
const NO_DISPLAY: Display = {};

/** A metric's value in the exercise's units: "116.5 kg", "8 reps", "4:58 /km", "1 250 kg". */
export function perfValueText(metricId: string, value: number, units: ResolvedUnits, e: Display = NO_DISPLAY): string {
  const d = perfMetric(metricId);
  if (!d) return String(value);
  // Weights read in the unit the exercise shows its weight column in (kg or lb), whichever of
  // weight, added weight or assistance it logs.
  const weightUnit = (e.display?.load ?? e.display?.added_load ?? e.display?.assistance ?? units.load) as UnitId;
  if (d.id === 'set_volume' || d.id === 'session_volume') return `${Math.round(fromSI(weightUnit, value)).toLocaleString('en')} ${UNITS[weightUnit].symbol}`;
  const unit = d.unit === 'load' ? weightUnit : unitFor(d.unit, { display: e.display ?? {} }, units);
  if (unit == null) {
    const n = Math.round(value).toLocaleString('en');
    return d.unit === 'reps' ? `${n} ${value === 1 ? 'rep' : 'reps'}` : d.unit === 'level' ? `level ${n}` : n;
  }
  return formatSI(unit, value, d.id !== 'e1rm');
}

export const ordinal = (n: number) => {
  const tens = n % 100;
  const s = tens >= 11 && tens <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${s}`;
};

/** Where a value placed, in words: "Best ever", "2nd best", "Ties your best", "First time". */
export function rankWords(r: Pick<PerfRank, 'rank' | 'tie' | 'of'>): string {
  if (r.of === 0) return 'First time';
  if (r.tie) return r.rank === 1 ? 'Ties your best' : `Ties your ${ordinal(r.rank)} best`;
  return r.rank === 1 ? 'Best ever' : `${ordinal(r.rank)} best`;
}

/** "Best ever" for gold, "2nd best ever" and "3rd best ever" for the others: a notice's words. */
export const medalWords = (rank: 1 | 2 | 3) => (rank === 1 ? 'Best ever' : `${ordinal(rank)} best ever`);

/** The best medal each set holds. */
export function setMedals(records: readonly Pick<MedalRecord, 'setId' | 'rank'>[]): ReadonlyMap<string, Medal> {
  const best = new Map<string, Medal>();
  for (const r of records) if (r.setId && (best.get(r.setId) ?? 4) > r.rank) best.set(r.setId, r.rank as Medal);
  return best;
}

/** What of a workout one exercise earned: its PRs (a set or all its sets together, one each), how many, and the best medal. Every card counts with this, so they add up to the workout's PRs. */
export function exercisePrs<R extends MedalRecord>(records: readonly R[], instances: ReadonlySet<string>): { records: R[]; count: number; best: Medal | null; /** The best of those held by all its sets together, no set's own. */ whole: R | null } {
  const mine = records.filter((r) => instances.has(r.exerciseInstanceId));
  const prs = recordAchievements(mine);
  return { records: mine, count: prs.length, best: prs.reduce<Medal | null>((b, p) => (b === null || p.rank < b ? p.rank : b), null), whole: mine.filter((r) => r.setId === null).sort((a, b) => a.rank - b.rank)[0] ?? null };
}
/** "2 PRs, best gold". */
export const prsSay = (count: number, best: Medal) => `${count} ${count === 1 ? 'PR' : 'PRs'}, best ${MEDALS[best]}`;
