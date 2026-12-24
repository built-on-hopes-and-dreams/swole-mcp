/**
 * Performance metrics and records (ADR 0024). Exercise-agnostic: which metrics an exercise has is
 * read from its columns and body fraction, never from its name. Everything here is a pure
 * function of (what the exercise is, the logged sets), so the phone can derive it live during a
 * workout, persist the medals a finished workout earned, and redraw charts after any edit.
 *
 * Two scopes:
 * - set metrics rank one completed set against every earlier set of the exercise (e1RM, heaviest,
 *   set volume, reps at a weight, distance, pace, …);
 * - session metrics rank one workout's total for the exercise against earlier workouts' totals.
 *
 * A medal (gold, silver, bronze) is a NEW value in the top 3 that beats at least one earlier value:
 * rank = 1 + the number of distinct earlier values that are strictly better. A value that only
 * equals an earlier one earns none, so repeating your best is not a record; a board of
 * 100 / 97.5 / 95 gives 98 silver.
 */
import { effectiveLoadKg, type MetricId } from './metrics.ts';
import type { CountedSets } from './set-types.ts';
import { compareInstants } from './db/time.ts';
import { e1rmKg } from './exercise-stats.ts';
import type { Workout, WorkoutRecord, WorkoutSet } from './workout.ts';

export type PerfMetricId =
  | 'e1rm'
  | 'heaviest'
  | 'set_volume'
  | 'reps_at_weight'
  | 'reps'
  | 'least_assistance'
  | 'distance'
  | 'duration'
  | 'pace'
  | 'speed'
  | 'height'
  | 'level'
  | 'calories'
  | 'session_volume'
  | 'session_reps'
  | 'session_distance'
  | 'session_time';

/** What the metrics read from the exercise itself (as it is now). */
export interface PerfFacts {
  metrics: readonly MetricId[];
  bodyFraction: number;
}

export interface PerfMetricDef {
  id: PerfMetricId;
  /** Full name, e.g. in a record list: "Estimated 1-rep max". */
  label: string;
  /** Short name for chips and toasts: "e1RM". */
  short: string;
  scope: 'set' | 'session';
  better: 'higher' | 'lower';
  /** Column whose unit formats the value (values are SI, like the column). */
  unit: MetricId;
  /** Drawn as a chart on the exercise page (a grouped board like reps-at-a-weight is not). */
  chart: boolean;
  /**
   * Its value is computed from effective load, which counts body mass on a bodyweight exercise
   * (ADR 0024). Social copies hide it there unless the viewer may see the owner's body data (ADR 0029).
   */
  usesBodyMass: boolean;
  applies: (f: PerfFacts) => boolean;
}

const has = (f: PerfFacts, m: MetricId) => f.metrics.includes(m);
const hasLoadColumn = (f: PerfFacts) => has(f, 'load') || has(f, 'added_load') || has(f, 'assistance');
/** Reps against a resistance: a load column, or the body itself. */
const weighted = (f: PerfFacts) => has(f, 'reps') && (hasLoadColumn(f) || f.bodyFraction > 0);

/** In display order: the most telling first. Add one here and charts, ranks and toasts pick it up. */
export const PERF_METRICS: readonly PerfMetricDef[] = [
  { id: 'e1rm', label: 'Estimated 1-rep max', short: 'e1RM', scope: 'set', better: 'higher', unit: 'load', chart: true, usesBodyMass: true, applies: weighted },
  { id: 'heaviest', label: 'Heaviest weight', short: 'Heaviest', scope: 'set', better: 'higher', unit: 'load', chart: true, usesBodyMass: false, applies: (f) => has(f, 'load') || has(f, 'added_load') },
  { id: 'least_assistance', label: 'Least assistance', short: 'Assistance', scope: 'set', better: 'lower', unit: 'assistance', chart: true, usesBodyMass: false, applies: (f) => has(f, 'assistance') },
  { id: 'set_volume', label: 'Best set volume', short: 'Set volume', scope: 'set', better: 'higher', unit: 'load', chart: true, usesBodyMass: true, applies: weighted },
  { id: 'reps_at_weight', label: 'Most reps at this weight', short: 'Reps at weight', scope: 'set', better: 'higher', unit: 'reps', chart: false, usesBodyMass: false, applies: (f) => has(f, 'reps') && hasLoadColumn(f) },
  { id: 'reps', label: 'Most reps in a set', short: 'Reps', scope: 'set', better: 'higher', unit: 'reps', chart: true, usesBodyMass: false, applies: (f) => has(f, 'reps') && !hasLoadColumn(f) },
  { id: 'distance', label: 'Longest distance', short: 'Distance', scope: 'set', better: 'higher', unit: 'distance', chart: true, usesBodyMass: false, applies: (f) => has(f, 'distance') },
  { id: 'duration', label: 'Longest time', short: 'Time', scope: 'set', better: 'higher', unit: 'duration', chart: true, usesBodyMass: false, applies: (f) => has(f, 'duration') },
  { id: 'pace', label: 'Fastest pace', short: 'Pace', scope: 'set', better: 'lower', unit: 'pace', chart: true, usesBodyMass: false, applies: (f) => has(f, 'pace') || (has(f, 'distance') && has(f, 'duration')) },
  { id: 'speed', label: 'Top speed', short: 'Speed', scope: 'set', better: 'higher', unit: 'speed', chart: true, usesBodyMass: false, applies: (f) => has(f, 'speed') },
  { id: 'height', label: 'Highest', short: 'Height', scope: 'set', better: 'higher', unit: 'height', chart: true, usesBodyMass: false, applies: (f) => has(f, 'height') },
  { id: 'level', label: 'Highest level', short: 'Level', scope: 'set', better: 'higher', unit: 'level', chart: true, usesBodyMass: false, applies: (f) => has(f, 'level') },
  { id: 'calories', label: 'Most calories in a set', short: 'Calories', scope: 'set', better: 'higher', unit: 'calories', chart: true, usesBodyMass: false, applies: (f) => has(f, 'calories') },
  { id: 'session_volume', label: 'Session volume', short: 'Session volume', scope: 'session', better: 'higher', unit: 'load', chart: true, usesBodyMass: true, applies: weighted },
  { id: 'session_reps', label: 'Reps in a session', short: 'Session reps', scope: 'session', better: 'higher', unit: 'reps', chart: true, usesBodyMass: false, applies: (f) => has(f, 'reps') && !hasLoadColumn(f) },
  { id: 'session_distance', label: 'Distance in a session', short: 'Session distance', scope: 'session', better: 'higher', unit: 'distance', chart: true, usesBodyMass: false, applies: (f) => has(f, 'distance') },
  { id: 'session_time', label: 'Time in a session', short: 'Session time', scope: 'session', better: 'higher', unit: 'duration', chart: true, usesBodyMass: false, applies: (f) => has(f, 'duration') },
];

const DEFS = new Map(PERF_METRICS.map((d) => [d.id, d]));
export const perfMetric = (id: string): PerfMetricDef | undefined => DEFS.get(id as PerfMetricId);
export const perfMetricsFor = (f: PerfFacts): PerfMetricDef[] => PERF_METRICS.filter((d) => d.applies(f));

/** True when `a` beats `b` for this metric. */
export const perfBetter = (d: PerfMetricDef, a: number, b: number) => (d.better === 'lower' ? a < b : a > b);

export type Medal = 1 | 2 | 3;
export const MEDALS = { 1: 'gold', 2: 'silver', 3: 'bronze' } as const;

/** The group a set belongs to for a grouped metric: reps-at-a-weight compares sets at the same logged weight. */
const weightGroup = (v: WorkoutSet['values']) => String(Math.round(((v.load ?? 0) + (v.added_load ?? 0) - (v.assistance ?? 0)) * 100) / 100);

/** One set's value for every set metric that applies and can be computed. SI. */
export function setPerformance(
  values: WorkoutSet['values'],
  f: PerfFacts,
  bodyMassKg: number | null,
): { metric: PerfMetricId; value: number; group: string }[] {
  const out: { metric: PerfMetricId; value: number; group: string }[] = [];
  const push = (metric: PerfMetricId, value: number | null | undefined, group = '') => {
    if (value != null && Number.isFinite(value)) out.push({ metric, value, group });
  };
  const reps = values.reps;
  const lifted = reps == null || reps > 0; // a set with a reps column needs at least one rep
  for (const d of perfMetricsFor(f)) {
    if (d.scope !== 'set') continue;
    switch (d.id) {
      case 'e1rm':
      case 'set_volume': {
        if (reps == null || reps <= 0) break;
        const load = effectiveLoadKg(values, { bodyFraction: f.bodyFraction, bodyMassKg });
        if (load == null || load <= 0) break;
        push(d.id, d.id === 'e1rm' ? e1rmKg(load, reps) : load * reps);
        break;
      }
      case 'heaviest': {
        const w = (values.load ?? 0) + (values.added_load ?? 0);
        if (lifted && w > 0) push(d.id, w);
        break;
      }
      case 'least_assistance':
        if (lifted && values.assistance != null) push(d.id, values.assistance);
        break;
      case 'reps_at_weight':
        if (reps != null && reps > 0) push(d.id, reps, weightGroup(values));
        break;
      case 'pace': {
        if (values.pace != null && values.pace > 0) push(d.id, values.pace);
        else if (values.distance != null && values.distance > 0 && values.duration != null && values.duration > 0) push(d.id, values.duration / values.distance);
        break;
      }
      default: {
        const v = values[d.id as MetricId];
        if (v != null && v > 0) push(d.id, v);
      }
    }
  }
  return out;
}

// ── entries and ranks ───────────────────────────────────────────────────────

/** One value on a board: a set (setId) or a session total (setId null) of one exercise. */
export interface PerfEntry {
  metric: PerfMetricId;
  /** Sub-board, e.g. the logged weight for reps-at-weight; '' when the metric has none. */
  group: string;
  value: number;
  workoutId: string;
  /** The workout's start: the board's time axis. */
  at: string;
  exerciseInstanceId: string;
  setId: string | null;
}

export type FactsOf = (exerciseId: string, w: Workout) => PerfFacts;

/** Facts from the library when known, else the columns this workout logged (no body fraction). */
export const factsOrLogged =
  (lookup: (exerciseId: string) => PerfFacts | undefined): FactsOf =>
  (exerciseId, w) =>
    lookup(exerciseId) ?? {
      metrics: [...new Set(w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.metrics))],
      bodyFraction: 0,
    };

/** Completed sets that count, in the order they were ticked. */
function countedSets(w: Pick<Workout, 'exercises'>, exerciseId: string, counted: CountedSets) {
  const out: { e: Workout['exercises'][number]; s: WorkoutSet; i: number }[] = [];
  let i = 0;
  for (const e of w.exercises) {
    if (e.exerciseId !== exerciseId) continue;
    for (const s of e.sets) {
      i++;
      if (s.doneAt && counted.has(s.type)) out.push({ e, s, i });
    }
  }
  return out.sort((a, b) => compareInstants(a.s.doneAt!, b.s.doneAt!) || a.i - b.i);
}

/** Every entry one workout adds to an exercise's boards: its sets, then its session totals. */
export function workoutEntries(w: Workout, exerciseId: string, f: PerfFacts, bodyMassKg: number | null, counted: CountedSets): PerfEntry[] {
  const sets = countedSets(w, exerciseId, counted);
  if (sets.length === 0) return [];
  const out: PerfEntry[] = [];
  for (const { e, s } of sets)
    for (const p of setPerformance(s.values, f, bodyMassKg))
      out.push({ ...p, workoutId: w.id, at: w.startedAt, exerciseInstanceId: e.id, setId: s.id });
  const first = sets[0]!.e.id;
  const total = (metric: PerfMetricId, value: number) => {
    if (value > 0) out.push({ metric, group: '', value, workoutId: w.id, at: w.startedAt, exerciseInstanceId: first, setId: null });
  };
  for (const d of perfMetricsFor(f)) {
    if (d.scope !== 'session') continue;
    const sum = (pick: (s: WorkoutSet) => number | null) => sets.reduce((acc, { s }) => acc + (pick(s) ?? 0), 0);
    if (d.id === 'session_volume')
      total(d.id, sum((s) => (s.values.reps ? (effectiveLoadKg(s.values, { bodyFraction: f.bodyFraction, bodyMassKg }) ?? 0) * s.values.reps : 0)));
    else if (d.id === 'session_reps') total(d.id, sum((s) => s.values.reps ?? 0));
    else if (d.id === 'session_distance') total(d.id, sum((s) => s.values.distance ?? 0));
    else if (d.id === 'session_time') total(d.id, sum((s) => s.values.duration ?? 0));
  }
  return out;
}

/** Earlier entries, as the distinct values per metric and group, best first. */
export class Board {
  private values: Map<string, number[]>;
  /** Builds from entries in O(n log n): each metric (and group) sorted best first, one copy of each value. */
  constructor(entries: Iterable<PerfEntry> = [], values?: Map<string, number[]>) {
    if (values) {
      this.values = values;
      return;
    }
    this.values = new Map();
    for (const e of entries) {
      const k = this.key(e.metric, e.group);
      const list = this.values.get(k) ?? this.values.set(k, []).get(k)!;
      list.push(e.value);
    }
    for (const [k, list] of this.values) {
      const d = perfMetric(k.slice(0, k.indexOf('|')))!;
      list.sort((a, b) => (perfBetter(d, a, b) ? -1 : perfBetter(d, b, a) ? 1 : 0));
      let w = 0;
      for (const v of list) if (w === 0 || !same(list[w - 1]!, v)) list[w++] = v;
      list.length = w;
    }
  }
  private key = (metric: PerfMetricId | string, group: string) => `${metric}|${group}`;
  /** A copy to add to without touching this one. */
  clone(): Board {
    return new Board([], new Map([...this.values].map(([k, v]) => [k, v.slice()])));
  }
  get empty() {
    return this.values.size === 0;
  }
  /** How many distinct values are strictly better than `value` (binary search: the list is best first). */
  private better(list: readonly number[], d: PerfMetricDef, value: number) {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (!same(list[mid]!, value) && perfBetter(d, list[mid]!, value)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  add(e: Pick<PerfEntry, 'metric' | 'group' | 'value'>) {
    const d = perfMetric(e.metric)!;
    const k = this.key(e.metric, e.group);
    const list = this.values.get(k) ?? this.values.set(k, []).get(k)!;
    const at = this.better(list, d, e.value);
    if (at < list.length && same(list[at]!, e.value)) return;
    list.splice(at, 0, e.value);
  }
  /** Where a value would place: 1 + the distinct values strictly better. `tie` when it equals one. */
  rank(metric: PerfMetricId, group: string, value: number): { rank: number; tie: boolean } {
    const d = perfMetric(metric)!;
    const list = this.values.get(this.key(metric, group)) ?? [];
    const at = this.better(list, d, value);
    return { rank: at + 1, tie: at < list.length && same(list[at]!, value) };
  }
  /** How many distinct values the board holds for a metric (and group). */
  size(metric: PerfMetricId, group = '') {
    return this.values.get(this.key(metric, group))?.length ?? 0;
  }
  /** Whether some value on the board is strictly worse than `value`. */
  beats(metric: PerfMetricId, group: string, value: number) {
    const r = this.rank(metric, group, value);
    return r.rank - 1 + (r.tie ? 1 : 0) < this.size(metric, group);
  }
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

export const medalOf = (r: { rank: number; tie: boolean }): Medal | null => (!r.tie && r.rank <= 3 ? (r.rank as Medal) : null);

/** One metric of one set (or session total) and where it placed when it was done. */
export interface PerfRank {
  metric: PerfMetricId;
  group: string;
  value: number;
  /** 1 = best ever at the time. With `tie`, it equals an earlier value at that place. */
  rank: number;
  tie: boolean;
  /** How many distinct earlier values there were to beat (0 = first time). */
  of: number;
  medal: Medal | null;
}

export interface WorkoutRanks {
  /** Per completed set id. */
  sets: Map<string, PerfRank[]>;
  /** Session totals per exercise id. */
  sessions: Map<string, { exerciseInstanceId: string; ranks: PerfRank[] }>;
  /** The medals, as stored on a finished workout. */
  records: WorkoutRecord[];
}

/**
 * Ranks every completed set and session total of `w` against what came before it: `history`
 * (entries of earlier workouts, per exercise), then the sets of `w` ticked before it. Used live
 * while the workout runs and once more when it finishes, to store its records.
 *
 * A medal needs a beaten value: none in an exercise's first session, and none for a value that is
 * worse than every earlier one (with two earlier sessions, the worst of three is not "bronze").
 */
export function rankWorkout(
  w: Workout,
  history: (exerciseId: string) => readonly PerfEntry[] | Board,
  factsOf: FactsOf,
  bodyMassKg: number | null,
  counted: CountedSets,
): WorkoutRanks {
  const out: WorkoutRanks = { sets: new Map(), sessions: new Map(), records: [] };
  const ids = [...new Set(w.exercises.map((e) => e.exerciseId))];
  for (const exerciseId of ids) {
    const h = history(exerciseId);
    // Earlier workouts only (never changed here), and a copy that also takes this workout's sets.
    const before = h instanceof Board ? h : new Board(h);
    const board = before.clone();
    // An exercise's first session has nothing to beat: records start from the second one.
    const first = before.empty;
    const f = factsOf(exerciseId, w);
    for (const entry of workoutEntries(w, exerciseId, f, bodyMassKg, counted)) {
      const r = board.rank(entry.metric, entry.group, entry.value);
      const of = board.size(entry.metric, entry.group);
      // A medal must beat something from an earlier workout: climbing through today's own lighter
      // sets is not a record. Its place counts today's earlier sets too, so a repeat earns none.
      const medal = first || !before.beats(entry.metric, entry.group, entry.value) ? null : medalOf(r);
      const rank: PerfRank = { metric: entry.metric, group: entry.group, value: entry.value, ...r, of, medal };
      if (entry.setId) {
        const list = out.sets.get(entry.setId) ?? out.sets.set(entry.setId, []).get(entry.setId)!;
        list.push(rank);
        board.add(entry); // later sets of this workout rank against it
      } else {
        const s = out.sessions.get(exerciseId) ?? out.sessions.set(exerciseId, { exerciseInstanceId: entry.exerciseInstanceId, ranks: [] }).get(exerciseId)!;
        s.ranks.push(rank);
      }
      if (rank.medal)
        out.records.push({
          exerciseInstanceId: entry.exerciseInstanceId,
          setId: entry.setId,
          exerciseId,
          kind: entry.metric,
          value: entry.value,
          rank: rank.medal,
        });
    }
  }
  return out;
}

/** Best medal among records (1 = gold), or null. */
export const bestMedal = (records: readonly Pick<WorkoutRecord, 'rank'>[]): Medal | null =>
  records.reduce<Medal | null>((m, r) => (m == null || r.rank < m ? (r.rank as Medal) : m), null);

// ── charts ──────────────────────────────────────────────────────────────────

export interface PerfPoint {
  workoutId: string;
  at: string;
  value: number;
  /** The set that made it; null for a session total. */
  setId: string | null;
}

export interface PerfSeries {
  metric: PerfMetricId;
  /** One point per session: its best set (or its total), oldest first. */
  points: PerfPoint[];
  /** The latest session's point. */
  current: PerfPoint;
  /** The best point (the earliest, when tied). */
  best: PerfPoint;
  /** The three best distinct values, each held by the first set to reach it. */
  top: (PerfPoint & { medal: Medal })[];
}

/** Every chartable metric of one exercise over the given finished workouts. */
export function exerciseSeries(workouts: readonly Workout[], exerciseId: string, lookup: (exerciseId: string) => PerfFacts | undefined, fallbackBodyMassKg: number | null, counted: CountedSets): PerfSeries[] {
  const factsOf = factsOrLogged(lookup);
  const ordered = [...workouts].sort((a, b) => compareInstants(a.startedAt, b.startedAt) || a.id.localeCompare(b.id));
  const byMetric = new Map<PerfMetricId, { points: PerfPoint[]; all: PerfPoint[] }>();
  for (const w of ordered) {
    const entries = workoutEntries(w, exerciseId, factsOf(exerciseId, w), w.bodyMassKg ?? fallbackBodyMassKg, counted);
    const sessionBest = new Map<PerfMetricId, PerfPoint>();
    for (const e of entries) {
      const d = perfMetric(e.metric)!;
      if (!d.chart) continue;
      const p: PerfPoint = { workoutId: e.workoutId, at: e.at, value: e.value, setId: e.setId };
      const m = byMetric.get(e.metric) ?? byMetric.set(e.metric, { points: [], all: [] }).get(e.metric)!;
      m.all.push(p);
      const prev = sessionBest.get(e.metric);
      if (!prev || perfBetter(d, p.value, prev.value)) sessionBest.set(e.metric, p);
    }
    for (const [metric, p] of sessionBest) byMetric.get(metric)!.points.push(p);
  }
  const out: PerfSeries[] = [];
  for (const d of PERF_METRICS) {
    const m = byMetric.get(d.id);
    if (!m || m.points.length === 0) continue;
    const best = m.points.reduce((b, p) => (perfBetter(d, p.value, b.value) ? p : b));
    const top: (PerfPoint & { medal: Medal })[] = [];
    for (const p of m.all) {
      if (top.some((x) => same(x.value, p.value))) continue;
      top.push({ ...p, medal: 1 });
    }
    top.sort((a, b) => (perfBetter(d, a.value, b.value) ? -1 : perfBetter(d, b.value, a.value) ? 1 : 0));
    out.push({
      metric: d.id,
      points: m.points,
      current: m.points[m.points.length - 1]!,
      best,
      top: top.slice(0, 3).map((p, i) => ({ ...p, medal: (i + 1) as Medal })),
    });
  }
  return out;
}
