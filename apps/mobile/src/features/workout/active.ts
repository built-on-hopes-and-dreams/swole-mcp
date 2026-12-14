import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import { createStore, type StoreApi } from 'zustand';
import { setTypesFor, workoutDraftSchema, type MetricId, type SetTypeId, type SetValues, type Workout, type WorkoutExercise, type WorkoutSet, type WorkoutTemplate } from '@swole/shared';
import type { LocalDb } from '../../data/db';
import { enqueue, type SyncEngine } from '../../data/sync';
import type { CatalogExercise } from '../exercises/types';
import { createTypingBuffer } from './typingBuffer';

/**
 * The active workout (ADR 0008): a local-only draft. In memory for the UI, written to the
 * `active_workout` row on every change (debounced) and on backgrounding, so a killed app resumes
 * exactly where it was. Finishing moves it into `workouts` + the outbox in one transaction.
 */

const now = () => new Date().toISOString();
const uuid = () => Crypto.randomUUID();
const SAVE_DEBOUNCE_MS = 300;
/** Typed edits are saved to disk (not applied to the screen) once typing pauses this long. */
const TYPING_IDLE_MS = 500;

export interface ActiveWorkoutState {
  workout: Workout | null;
  /**
   * The last finished workout as it was planned (all sets, done or not), in memory only.
   * "Update template" compares against this, so skipping sets doesn't count as a change.
   */
  lastPlan: Workout | null;
}

export interface ActiveWorkoutActions {
  start: (template?: WorkoutTemplate) => void;
  addExercise: (ex: CatalogExercise) => void;
  replaceExercise: (instanceId: string, ex: CatalogExercise) => void;
  removeExercise: (instanceId: string) => void;
  moveExercise: (instanceId: string, toIndex: number) => void;
  setNote: (instanceId: string, note: string) => void;
  setDisplayUnit: (instanceId: string, metric: MetricId, unit: string) => void;
  addSet: (instanceId: string) => void;
  removeSet: (instanceId: string, setId: string) => void;
  setSetType: (instanceId: string, setId: string, type: SetTypeId) => void;
  setRest: (instanceId: string, setId: string, restSec: number | null) => void;
  /** Same rest after every set of the exercise. */
  setRestAll: (instanceId: string, restSec: number | null) => void;
  setSetNote: (instanceId: string, setId: string, note: string) => void;
  setValue: (instanceId: string, setId: string, metric: MetricId, si: number | null) => void;
  completeSet: (instanceId: string, setId: string) => void;
  /**
   * Keystroke edits (ADR 0013). Buffered outside React state so typing never re-renders the
   * screen. Applied in one update on `commitTyped` (the keypad closed) and before every other
   * action, so ticking a set right after typing always sees the typed value. A pause in typing
   * saves the buffered result to disk only.
   */
  typeValue: (instanceId: string, setId: string, metric: MetricId, si: number | null) => void;
  typeNote: (instanceId: string, note: string) => void;
  typeSetNote: (instanceId: string, setId: string, note: string) => void;
  /** Applies buffered keystrokes now (field blur/unmount). */
  commitTyped: () => void;
  resetSet: (instanceId: string, setId: string) => void;
  rename: (name: string) => void;
  cancel: () => void;
  /**
   * Saves the workout locally, queues it for sync, clears the draft. Returns the saved workout.
   * `bodyMassKg`: the user's weight now, kept with the workout for bodyweight volume and records.
   */
  finish: (bodyMassKg?: number | null) => Workout | null;
}

export type ActiveWorkoutStore = StoreApi<ActiveWorkoutState> & { actions: ActiveWorkoutActions };

function newSet(values: SetValues, from?: Pick<WorkoutSet, 'type' | 'restSec'>): WorkoutSet {
  return { id: uuid(), type: from?.type ?? 'main', values: { ...values }, restSec: from?.restSec ?? null, note: '', doneAt: null };
}

function fromCatalog(ex: CatalogExercise): WorkoutExercise {
  return {
    id: uuid(),
    exerciseId: ex.id,
    name: ex.name,
    metrics: [...ex.metrics],
    setTypes: setTypesFor(ex.setTypes, ex.metrics),
    display: {},
    note: '',
    sets: Array.from({ length: ex.defaultSetCount }, () => newSet(ex.defaults)),
  };
}

export function createActiveWorkoutStore(db: LocalDb, sync: SyncEngine): ActiveWorkoutStore {
  const row = db.sql.getFirstSync<{ doc: string }>('SELECT doc FROM active_workout WHERE slot = 1');
  const restored = row ? workoutDraftSchema.safeParse(JSON.parse(row.doc)) : null;
  const store = createStore<ActiveWorkoutState>(() => ({ workout: restored?.success ? restored.data : null, lastPlan: null }));

  // ── persistence ──
  let timer: ReturnType<typeof setTimeout> | null = null;
  const writeDraft = (w: Workout) => {
    db.sql.runSync('INSERT OR REPLACE INTO active_workout (slot, doc, updated_at) VALUES (1, ?, ?)', JSON.stringify(w), w.updatedAt);
    db.changed('active_workout');
  };
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const w = store.getState().workout;
    if (w) writeDraft(w);
    else {
      db.sql.runSync('DELETE FROM active_workout');
      db.changed('active_workout');
    }
  };
  store.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
  });
  AppState.addEventListener('change', (s) => {
    if (s === 'active') return;
    commitTyped();
    if (timer) flush();
  });

  // ── edits ──
  const edit = (fn: (w: Workout) => Workout) => {
    const w = store.getState().workout;
    if (w) store.setState({ workout: { ...fn(w), updatedAt: now() } });
  };
  const editExercise = (instanceId: string, fn: (e: WorkoutExercise) => WorkoutExercise) =>
    edit((w) => ({ ...w, exercises: w.exercises.map((e) => (e.id === instanceId ? fn(e) : e)) }));
  const mapSet = (w: Workout, instanceId: string, setId: string, fn: (s: WorkoutSet) => WorkoutSet): Workout => ({
    ...w,
    exercises: w.exercises.map((e) => (e.id === instanceId ? { ...e, sets: e.sets.map((s) => (s.id === setId ? fn(s) : s)) } : e)),
  });
  const editSet = (instanceId: string, setId: string, fn: (s: WorkoutSet) => WorkoutSet) =>
    edit((w) => mapSet(w, instanceId, setId, fn));
  const withValue = (metric: MetricId, si: number | null) => (s: WorkoutSet): WorkoutSet => {
    if (s.doneAt) return s; // done sets are locked
    const values = { ...s.values };
    if (si == null) delete values[metric];
    else values[metric] = si;
    return { ...s, values };
  };

  // ── typing buffer (ADR 0013) ──
  const typing = createTypingBuffer<Workout>({
    apply: (run) => edit(run),
    // A killed app keeps what was typed, without re-rendering the screen mid-typing.
    onIdle: (run) => {
      const w = store.getState().workout;
      if (w) writeDraft(run(w));
    },
    idleMs: TYPING_IDLE_MS,
  });
  const commitTyped = typing.commit;
  const type = typing.type;

  const direct: Omit<ActiveWorkoutActions, 'typeValue' | 'typeNote' | 'typeSetNote' | 'commitTyped'> = {
    start: (template) => {
      if (store.getState().workout) return; // one active workout at a time; resume instead
      const t = now();
      store.setState({
        workout: {
          id: uuid(),
          name: template?.name ?? '', // asked for at the end if not set before
          templateId: template?.id ?? null,
          startedAt: t,
          endedAt: null,
          note: '',
          bodyMassKg: null,
          updatedAt: t,
          exercises: (template?.exercises ?? []).map((e) => ({
            id: uuid(),
            exerciseId: e.exerciseId,
            name: e.name,
            metrics: [...e.metrics],
            setTypes: [...e.setTypes],
            display: {},
            note: '',
            sets: e.sets.map((s) => newSet(s.values, s)),
          })),
        },
      });
      flush(); // a just-started workout must survive an immediate kill
    },
    addExercise: (ex) => edit((w) => ({ ...w, exercises: [...w.exercises, fromCatalog(ex)] })),
    replaceExercise: (instanceId, ex) =>
      editExercise(instanceId, (e) => {
        const fresh = fromCatalog(ex);
        // Keep the set count; values reset to the new exercise's defaults (columns may differ).
        const keep = (t: SetTypeId) => (fresh.setTypes.includes(t) ? t : 'main');
        return { ...fresh, id: e.id, note: e.note, sets: e.sets.map((s) => newSet(ex.defaults, { type: keep(s.type), restSec: s.restSec })) };
      }),
    removeExercise: (instanceId) => edit((w) => ({ ...w, exercises: w.exercises.filter((e) => e.id !== instanceId) })),
    moveExercise: (instanceId, toIndex) =>
      edit((w) => {
        const list = [...w.exercises];
        const from = list.findIndex((e) => e.id === instanceId);
        if (from < 0) return w;
        const [item] = list.splice(from, 1);
        list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, item!);
        return { ...w, exercises: list };
      }),
    setNote: (instanceId, note) => editExercise(instanceId, (e) => ({ ...e, note })),
    setDisplayUnit: (instanceId, metric, unit) => editExercise(instanceId, (e) => ({ ...e, display: { ...e.display, [metric]: unit } })),
    addSet: (instanceId) =>
      editExercise(instanceId, (e) => {
        // A new set copies the last set: the usual "same again". After a warm-up, the next is a working set.
        const last = e.sets[e.sets.length - 1];
        const type = !last || last.type === 'warmup' || last.type === 'cooldown' ? 'main' : last.type;
        return { ...e, sets: [...e.sets, newSet(last?.values ?? {}, { type, restSec: last?.restSec ?? null })] };
      }),
    removeSet: (instanceId, setId) => editExercise(instanceId, (e) => ({ ...e, sets: e.sets.filter((s) => s.id !== setId) })),
    setSetType: (instanceId, setId, type) => editSet(instanceId, setId, (s) => ({ ...s, type })),
    setRest: (instanceId, setId, restSec) => editSet(instanceId, setId, (s) => ({ ...s, restSec })),
    setRestAll: (instanceId, restSec) => editExercise(instanceId, (e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, restSec })) })),
    setSetNote: (instanceId, setId, note) => editSet(instanceId, setId, (s) => ({ ...s, note })),
    setValue: (instanceId, setId, metric, si) => editSet(instanceId, setId, withValue(metric, si)),
    completeSet: (instanceId, setId) => editSet(instanceId, setId, (s) => ({ ...s, doneAt: s.doneAt ?? now() })),
    resetSet: (instanceId, setId) => editSet(instanceId, setId, (s) => ({ ...s, doneAt: null })),
    cancel: () => {
      store.setState({ workout: null });
      flush();
    },
    rename: (name) => edit((w) => ({ ...w, name: name.slice(0, 80) })),
    finish: (bodyMassKg) => {
      const w = store.getState().workout;
      if (!w || !w.name.trim()) return null; // a saved workout always has a name
      const t = now();
      // Unfinished sets are dropped from the record; exercises with no done sets go too.
      const done: Workout = {
        ...w,
        name: w.name.trim(),
        endedAt: t,
        updatedAt: t,
        bodyMassKg: w.bodyMassKg ?? bodyMassKg ?? null,
        exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.doneAt) })).filter((e) => e.sets.length > 0),
      };
      db.sql.withTransactionSync(() => {
        // An upsert, not INSERT OR REPLACE: REPLACE deletes without firing the delete trigger
        // that marks exercise stats stale (data/local.ts).
        db.sql.runSync(
          `INSERT INTO workouts (id, started_at, ended_at, doc, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET started_at = excluded.started_at, ended_at = excluded.ended_at,
             doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
          done.id,
          done.startedAt,
          done.endedAt,
          JSON.stringify(done),
          done.updatedAt,
        );
        enqueue(db, { entity: 'workout', id: done.id, op: 'upsert', doc: done, updatedAt: done.updatedAt });
        db.sql.runSync('DELETE FROM active_workout');
      });
      if (timer) clearTimeout(timer);
      timer = null;
      store.setState({ workout: null, lastPlan: { ...w, endedAt: t } });
      db.changed('workouts', 'outbox', 'active_workout');
      sync.kick();
      return done;
    },
  };

  // Every other action applies buffered keystrokes first, so it acts on what the user typed.
  const flushed = Object.fromEntries(
    Object.entries(direct).map(([name, fn]) => [
      name,
      (...args: unknown[]) => {
        commitTyped();
        return (fn as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  ) as typeof direct;
  const actions: ActiveWorkoutActions = {
    ...flushed,
    typeValue: (instanceId, setId, metric, si) => type(`v:${setId}:${metric}`, (w) => mapSet(w, instanceId, setId, withValue(metric, si))),
    typeNote: (instanceId, note) =>
      type(`n:${instanceId}`, (w) => ({ ...w, exercises: w.exercises.map((e) => (e.id === instanceId ? { ...e, note } : e)) })),
    typeSetNote: (instanceId, setId, note) => type(`s:${setId}`, (w) => mapSet(w, instanceId, setId, (s) => ({ ...s, note }))),
    commitTyped,
  };

  return Object.assign(store, { actions });
}
