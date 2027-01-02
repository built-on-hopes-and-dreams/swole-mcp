/**
 * Per-exercise history summary (ADR 0021): what the Library list and the exercise Stats tab show.
 * A pure function of (the logged workouts, what the exercise is now), so the device can cache it
 * and rebuild it whenever either changes. Logged values are read as logged; the interpretation
 * (body fraction) is read from the exercise as it is now.
 */
import { effectiveLoadKg, metric, type MetricId } from './metrics.ts';
import { countedKey, setCount, type CountedSets, type SetTypeId } from './set-types.ts';
import { compareInstants } from './db/time.ts';
import { recordAchievements, setVolumeKg, type Workout } from './workout.ts';

/** What the summary reads from the exercise itself. Changing any of these changes the summary. */
export interface SummaryFacts {
  metrics: readonly MetricId[];
  bodyFraction: number;
}

/** What tracks progress: the estimated one-rep max, or one of the exercise's own columns. */
export type ProgressKind = 'e1rm' | MetricId;

export interface ExerciseSummary {
  exerciseId: string;
  /** Workouts with at least one counting set of it. */
  sessions: number;
  /** A left and a right set are one. */
  sets: number;
  reps: number;
  volumeKg: number;
  firstAt: string | null;
  lastAt: string | null;
  /** Medals earned with it, one per set or session total that holds any, from the records finished workouts stored (ADR 0024). */
  medals: { gold: number; silver: number; bronze: number };
  /** Best medal of its latest session (1 gold … 3 bronze), or null when that session earned none. */
  lastMedal: 1 | 2 | 3 | null;
  progress: {
    kind: ProgressKind;
    /** Best session value, SI (kg for e1rm). "Best" follows the metric: the lowest pace, the highest anything else. */
    best: number | null;
    bestAt: string | null;
    /** One point per session, oldest first, the last `SPARK_POINTS`. */
    points: { at: string; value: number }[];
  };
}

export const SPARK_POINTS = 24;

/** Columns that can stand for progress on their own, most telling first. */
const PROGRESS_ORDER: readonly MetricId[] = ['reps', 'distance', 'duration', 'height', 'level', 'speed', 'calories', 'pace', 'added_load', 'load', 'assistance'];

/** Which number tracks progress for an exercise with these columns. */
export function progressKind(f: SummaryFacts): ProgressKind {
  const has = (m: MetricId) => f.metrics.includes(m);
  if (has('reps') && (has('load') || has('added_load') || has('assistance') || f.bodyFraction > 0)) return 'e1rm';
  return PROGRESS_ORDER.find(has) ?? f.metrics[0] ?? 'duration';
}

/** True when `a` is a better session than `b` for this kind of progress. */
export const isBetter = (kind: ProgressKind, a: number, b: number) => (kind !== 'e1rm' && metric(kind).better === 'lower' ? a < b : a > b);

/** Estimated one-rep max (Epley). Above 20 reps nobody has tested the formula, so it counts no more there (ADR 0122). */
export const e1rmKg = (loadKg: number, reps: number) => (reps <= 1 ? loadKg : loadKg * (1 + Math.min(reps, 20) / 30));

/**
 * The key the summary depends on besides the workouts: a cached summary with another key is stale.
 * Body mass matters only to bodyweight moves (old workouts without their own weigh-in use it).
 */
export function summaryInputKey(f: SummaryFacts | undefined, fallbackBodyMassKg: number | null, counted: CountedSets): string {
  if (!f) return `v5|${countedKey(counted)}|none`;
  return ['v5', countedKey(counted), f.metrics.join(','), f.bodyFraction, f.bodyFraction > 0 ? (fallbackBodyMassKg ?? 'null') : '-'].join('|');
}

export function summarizeExercise(
  exerciseId: string,
  workouts: readonly Workout[],
  facts: SummaryFacts | undefined,
  fallbackBodyMassKg: number | null,
  countedTypes: CountedSets,
): ExerciseSummary {
  const f: SummaryFacts = facts ?? { metrics: [], bodyFraction: 0 };
  const kind = progressKind(
    facts ?? { metrics: [...new Set(workouts.flatMap((w) => w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.metrics)))], bodyFraction: 0 },
  );
  const out: ExerciseSummary = {
    exerciseId,
    sessions: 0,
    sets: 0,
    reps: 0,
    volumeKg: 0,
    firstAt: null,
    lastAt: null,
    medals: { gold: 0, silver: 0, bronze: 0 },
    lastMedal: null,
    progress: { kind, best: null, bestAt: null, points: [] },
  };
  const ordered = [...workouts].sort((a, b) => compareInstants(a.startedAt, b.startedAt) || a.id.localeCompare(b.id));
  const points: { at: string; value: number }[] = [];
  for (const w of ordered) {
    const bodyMassKg = w.bodyMassKg ?? fallbackBodyMassKg;
    const ctx = { facts: () => ({ muscles: [], bodyFraction: f.bodyFraction }), bodyMassKg };
    const counted: { type: SetTypeId }[] = [];
    let sessionBest: number | null = null;
    for (const e of w.exercises) {
      if (e.exerciseId !== exerciseId) continue;
      for (const s of e.sets) {
        if (!s.doneAt || !countedTypes.has(s.type)) continue;
        counted.push(s);
        out.reps += s.values.reps ?? 0;
        out.volumeKg += setVolumeKg(e, s, ctx) ?? 0;
        const v = setProgressValue(kind, s.values, f.bodyFraction, bodyMassKg);
        if (v != null && (sessionBest == null || isBetter(kind, v, sessionBest))) sessionBest = v;
      }
    }
    if (counted.length === 0) continue;
    let medal: 1 | 2 | 3 | null = null;
    // One medal per set (or session total) that holds any: a set that set three records is one PR.
    for (const a of recordAchievements(w.records.filter((r) => r.exerciseId === exerciseId))) {
      out.medals[a.rank === 1 ? 'gold' : a.rank === 2 ? 'silver' : 'bronze']++;
      if (medal == null || a.rank < medal) medal = a.rank;
    }
    out.lastMedal = medal;
    out.sessions++;
    out.sets += setCount(counted);
    out.firstAt ??= w.startedAt;
    out.lastAt = w.startedAt;
    if (sessionBest != null) {
      points.push({ at: w.startedAt, value: sessionBest });
      if (out.progress.best == null || isBetter(kind, sessionBest, out.progress.best)) {
        out.progress.best = sessionBest;
        out.progress.bestAt = w.startedAt;
      }
    }
  }
  out.progress.points = points.slice(-SPARK_POINTS);
  return out;
}

function setProgressValue(kind: ProgressKind, values: Partial<Record<MetricId, number>>, bodyFraction: number, bodyMassKg: number | null): number | null {
  if (kind !== 'e1rm') return values[kind] ?? null;
  const reps = values.reps;
  if (reps == null || reps <= 0) return null;
  const load = effectiveLoadKg(values, { bodyFraction, bodyMassKg });
  return load == null || load <= 0 ? null : e1rmKg(load, reps);
}
