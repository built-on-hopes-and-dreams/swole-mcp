import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Medal, PerfRank, Workout, WorkoutRanks } from '@swole/shared';
import { Board, latestQuery } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { finishedRev } from '../workout/read';
import { entriesBefore, rankAgainstLog, type FactsLibrary } from './records';

/**
 * Live records for the workout in progress (ADR 0024). Derived, never stored: it re-ranks the
 * workout's completed sets whenever they change (a tick, a reset, a value edited on a done set, a
 * deleted set), so an untick clears its medal by itself. RN-free, for node tests.
 *
 * When a set the lifter just ticked or changed earns a medal, or a better one, `onNews` hears of
 * it, together with its exercise's session total if that moved up too: one batch per change, so one
 * notice. Other sets that only re-rank (an earlier set unticked, say) change quietly. When a set loses
 * all its medals, `onCleared` hears (`session:<exerciseId>` for a session total), and `onReset` when
 * the workout ends or another starts. Not the first ranking after the app opens, a sync pull or a
 * new body weight: those make no news.
 *
 * Earlier workouts are those that started before this one, and the body weights are finish_workout's
 * (the latest weigh-in at or before the start for this workout, the latest of all for workouts with
 * none: `latestQuery`), so the live medals are the ones the finish stores. Boards are cached until
 * the log changes, so a tick only ranks the workout's own sets.
 */
export interface MedalNews {
  exerciseId: string;
  exerciseInstanceId: string;
  /** Null for a session total. */
  setId: string | null;
  /** The ranks that hold a medal, best first. */
  medals: PerfRank[];
}

export interface LiveRecordsState {
  workoutId: string | null;
  ranks: WorkoutRanks | null;
  /** Best medal per set id. */
  bySet: Record<string, Medal>;
  /** PRs so far: sets and session totals that hold a medal (one each, however many metrics). */
  count: number;
  best: Medal | null;
}

const EMPTY: LiveRecordsState = { workoutId: null, ranks: null, bySet: {}, count: 0, best: null };
/** A store that never holds records: for rows outside a live workout (hooks can't be skipped). */
export const NO_LIVE_RECORDS: StoreApi<LiveRecordsState> = createStore<LiveRecordsState>(() => EMPTY);

/** Each done set's own signature: what its ranks depend on. */
function setSigs(w: Workout): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of w.exercises) for (const s of e.sets) if (s.doneAt) out.set(s.id, JSON.stringify([e.exerciseId, s.type, s.doneAt, s.values]));
  return out;
}

const medalsOf = (ranks: readonly PerfRank[]) => ranks.filter((r) => r.medal != null).sort((a, b) => a.medal! - b.medal!);
/** Better than before: a medal where there was none, or a better best medal. */
const improved = (before: readonly PerfRank[], now: readonly PerfRank[]) => (now[0]?.medal ?? 4) < (before[0]?.medal ?? 4);

type Listeners = { onNews?: (batch: MedalNews[]) => void; onCleared?: (id: string) => void; onReset?: () => void };

export function createLiveRecords(engine: Engine, library: FactsLibrary & { version: () => string }) {
  /** What earlier workouts rank against: the finished workouts and the exercises' facts (never the running workout's ticks). */
  const logVersion = () => `${finishedRev(engine)}|${library.version()}`;
  const store = createStore<LiveRecordsState>(() => EMPTY);
  let key = '';
  let sigs = new Map<string, string>();
  let masses: { key: string; own: number | null; latest: number | null } | null = null;
  let cache: { version: string; boards: Map<string, Board> } | null = null;
  let listeners: Listeners = {};

  /** The board of everything before `w` for one exercise, cached until the log, body mass or workout changes. */
  const boardOf = (w: Pick<Workout, 'id' | 'startedAt'>, exerciseId: string, kg: number | null) => {
    const version = `${logVersion()}|${kg}|${w.id}|${w.startedAt}`;
    if (cache?.version !== version) cache = { version, boards: new Map() };
    let b = cache.boards.get(exerciseId);
    if (!b) cache.boards.set(exerciseId, (b = new Board(entriesBefore(engine, library, exerciseId, w, kg))));
    return b;
  };

  /** Ranks `w` with the cached boards; `kg` is the body weight of earlier workouts that have none. */
  const ranksFor = (w: Workout, kg: number | null) => rankAgainstLog(engine, library, w, kg, (id) => boardOf(w, id, kg));

  /** The body weights finish_workout gives `w`: its own (the latest weigh-in by its start) and the fallback (the latest). */
  const massesOf = (w: Pick<Workout, 'startedAt'>) => {
    const key = `${engine.version(['body_measurements'])}|${w.startedAt}`;
    if (masses?.key !== key) {
      const read = (at?: string) => {
        const q = latestQuery('weight', at);
        const [r] = engine.read('body_measurements', q.where, q.order, 1);
        return r ? Number(r.value) : null;
      };
      masses = { key, own: read(w.startedAt), latest: read() };
    }
    return masses;
  };

  /** Re-ranks `w` (the active workout, or null when none runs). Cheap when its done sets are unchanged. */
  function update(w: Workout | null) {
    const prev = store.getState();
    if (!w) {
      key = '';
      sigs = new Map();
      if (prev !== EMPTY) {
        store.setState(EMPTY, true);
        listeners.onReset?.();
      }
      return;
    }
    const now = setSigs(w);
    const kg = massesOf(w);
    const k = `${w.id}|${JSON.stringify([...now])}|${kg.own}|${kg.latest}|${logVersion()}`;
    if (k === key) return;
    key = k;
    // Sets the lifter just ticked or changed. A sync pull or weigh-in changes none of them.
    const sameWorkout = prev.workoutId === w.id;
    const changed = new Set<string>();
    if (sameWorkout) for (const [id, sig] of now) if (sigs.get(id) !== sig) changed.add(id);
    sigs = now;
    if (prev.workoutId && !sameWorkout) listeners.onReset?.();

    const ranks = ranksFor({ ...w, bodyMassKg: kg.own }, kg.latest);
    const bySet: Record<string, Medal> = {};
    for (const [setId, list] of ranks.sets) {
      const m = medalsOf(list)[0]?.medal;
      if (m) bySet[setId] = m;
    }
    let count = Object.keys(bySet).length;
    let best = Object.values(bySet).reduce<Medal | null>((b, m) => (b == null || m < b ? m : b), null);
    for (const s of ranks.sessions.values()) {
      const m = medalsOf(s.ranks)[0]?.medal;
      if (!m) continue;
      count++;
      if (best == null || m < best) best = m;
    }
    store.setState({ workoutId: w.id, ranks, bySet, count, best }, true);

    // News only within the same workout, never for the first ranking after the app opens.
    if (!sameWorkout || !prev.ranks) return;
    for (const setId of Object.keys(prev.bySet)) if (!bySet[setId]) listeners.onCleared?.(setId);
    for (const id of prev.ranks.sessions.keys())
      if (!ranks.sessions.get(id)?.ranks.some((r) => r.medal)) listeners.onCleared?.(`session:${id}`);
    const instanceOf = new Map(w.exercises.flatMap((e) => e.sets.map((s) => [s.id, e] as const)));
    const batch: MedalNews[] = [];
    const moved = new Set<string>();
    for (const setId of changed) {
      const medals = medalsOf(ranks.sets.get(setId) ?? []);
      const e = instanceOf.get(setId)!;
      moved.add(e.exerciseId);
      if (medals.length === 0 || !improved(medalsOf(prev.ranks.sets.get(setId) ?? []), medals)) continue;
      batch.push({ exerciseId: e.exerciseId, exerciseInstanceId: e.id, setId, medals });
    }
    for (const exerciseId of moved) {
      const s = ranks.sessions.get(exerciseId);
      const medals = medalsOf(s?.ranks ?? []);
      if (!s || medals.length === 0 || !improved(medalsOf(prev.ranks.sessions.get(exerciseId)?.ranks ?? []), medals)) continue;
      batch.push({ exerciseId, exerciseInstanceId: s.exerciseInstanceId, setId: null, medals });
    }
    if (batch.length) listeners.onNews?.(batch);
  }

  return Object.assign(store, {
    update,
    ranksFor,
    listen: (l: Listeners) => {
      listeners = l;
      return () => {
        if (listeners === l) listeners = {};
      };
    },
  });
}

export type LiveRecords = ReturnType<typeof createLiveRecords>;
