import { PERF_METRICS, type PerfMetricId, type PerfPoint, type PerfSeries, type WorkoutDraft } from '@swole/shared';

/**
 * One metric on the exercise chart: the finished sessions (null when there are none yet) and the
 * running workout's best so far (null when it has none). ADR 0024, "Charts".
 */
export interface ChartSeries {
  metric: PerfMetricId;
  finished: PerfSeries | null;
  live: PerfPoint | null;
}

/**
 * What the running workout's point depends on for one exercise: its id, its body mass and each
 * done set of that exercise (in every copy of it). Null when nothing of the exercise is done yet,
 * so the chart redraws only when a tick, an untick or an edit of a done set changes its point.
 */
export function liveSignature(w: WorkoutDraft | null, exerciseId: string): string | null {
  if (!w) return null;
  const parts: string[] = [];
  for (const e of w.exercises) {
    if (e.exerciseId !== exerciseId) continue;
    // Its columns too: an exercise missing from the library is measured on what was logged.
    parts.push(`#${e.metrics.join('+')}`);
    for (const s of e.sets) if (s.doneAt) parts.push(`${s.id}:${s.type}:${s.doneAt}:${JSON.stringify(s.values)}`);
  }
  return parts.some((x) => !x.startsWith('#')) ? `${w.id}|${w.startedAt}|${w.bodyMassKg ?? ''}|${parts.join(',')}` : null;
}

/**
 * Lines the running workout's points up with the finished series, metric by metric, in the
 * metrics' own order. A metric only the running workout has (the first session, or a column used
 * for the first time) gets a chart with no finished sessions. Once the workout is in the log (it
 * just finished), its own finished point stands and the live one is dropped, so it never shows twice.
 */
export function withLive(finished: readonly PerfSeries[], live: readonly PerfSeries[], liveWorkoutId: string | null): ChartSeries[] {
  const done = new Map(finished.map((s) => [s.metric, s]));
  const inLog = liveWorkoutId != null && finished.some((s) => s.points.some((p) => p.workoutId === liveWorkoutId));
  const now = new Map(inLog || !liveWorkoutId ? [] : live.map((s) => [s.metric, s.points[s.points.length - 1] ?? null]));
  const out: ChartSeries[] = [];
  for (const d of PERF_METRICS) {
    const f = done.get(d.id) ?? null;
    const l = now.get(d.id) ?? null;
    if (f || l) out.push({ metric: d.id, finished: f, live: l });
  }
  return out;
}

/**
 * The points to draw, oldest first: the latest finished sessions, then the running one last. It
 * stays last even if a synced workout started after it: it's the one still moving.
 */
export function chartPoints(c: ChartSeries, max: number): { point: PerfPoint; live: boolean }[] {
  const keep = Math.max(0, c.live ? max - 1 : max);
  const past = (keep ? (c.finished?.points ?? []).slice(-keep) : []).map((point) => ({ point, live: false }));
  return c.live ? [...past, { point: c.live, live: true }] : past;
}
