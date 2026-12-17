import { createStore, type StoreApi } from 'zustand';
import { setTypesFor, workoutDraftSchema, workoutFromTemplate, type ScheduledRef, type Template, type Workout, type WorkoutRanks } from '@swole/shared';
import { rankAgainstLog } from '../performance/records';
import type { LocalDb } from '../../data/local';
import { enqueue } from '../../data/outbox';
import type { ExerciseLibrary } from '../exercises/library';
import { createPlanActions, editSet, type PlanActions } from './planEdits';

/**
 * The active workout (ADR 0008): a local-only draft. In memory for the UI, written to the
 * `active_workout` row on every change (debounced) and on backgrounding, so a killed app resumes
 * exactly where it was. Finishing moves it into `workouts` + the outbox in one transaction.
 * Exercise and set edits are the shared plan actions (planEdits.ts, ADR 0023).
 */

const defaultNow = () => new Date().toISOString();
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

export interface ActiveWorkoutActions extends PlanActions {
  /** Starts empty, or from a template (its exercises and set ids, today's columns), maybe for a routine workout. */
  start: (template?: Template, scheduled?: ScheduledRef | null) => void;
  /** Points the running workout at another routine workout, or none (its routine's plan moved). */
  setScheduled: (scheduled: ScheduledRef | null) => void;
  completeSet: (instanceId: string, setId: string) => void;
  resetSet: (instanceId: string, setId: string) => void;
  rename: (name: string) => void;
  cancel: () => void;
  /**
   * Saves the workout locally, queues it for sync, clears the draft. Returns the saved workout.
   * `bodyMassKg`: the user's weight now, kept with the workout for bodyweight volume and records.
   */
  finish: (bodyMassKg?: number | null) => Workout | null;
  /** Links the last finished workout to a template made from it (save as template). */
  linkTemplate: (workoutId: string, templateId: string, templateUpdatedAt: string) => void;
  /**
   * Changes a workout's sharing: who may see it and which friends trained with it (ADR 0029).
   * The live workout takes it like any edit; a finished one is saved and queued, and the server
   * tags the friends when it arrives.
   */
  setSharing: (workoutId: string, sharing: Partial<Pick<Workout, 'audience' | 'companions'>>) => void;
}

export type ActiveWorkoutStore = StoreApi<ActiveWorkoutState> & { actions: ActiveWorkoutActions };

/**
 * RN-free so node tests can drive it: the caller hands in ids, the sync kick and a way to hear
 * that the app went to the background (UserScope wires AppState and expo-crypto).
 */
export function createActiveWorkoutStore(
  db: LocalDb,
  sync: { kick: () => void },
  library: Pick<ExerciseLibrary, 'get' | 'prefs'>,
  o: {
    uuid: () => string;
    onBackground?: (fn: () => void) => void;
    now?: () => string;
    /** Ranks a finishing workout (ADR 0024). The live records pass theirs, so nothing is read twice. */
    rank?: (w: Workout, bodyMassKg: number | null) => WorkoutRanks;
  },
): ActiveWorkoutStore {
  const uuid = o.uuid;
  const now = o.now ?? defaultNow;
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
  o.onBackground?.(() => {
    commitTyped();
    if (timer) flush();
  });

  // ── edits ──
  const edit = (fn: (w: Workout) => Workout) => {
    const w = store.getState().workout;
    if (w) store.setState({ workout: { ...fn(w), updatedAt: now() } });
  };
  const plan = createPlanActions<Workout>({
    edit,
    uuid,
    prefs: (id) => library.prefs().get(id),
    idleMs: TYPING_IDLE_MS,
    // A killed app keeps what was typed, without re-rendering the screen mid-typing.
    onIdle: (run) => {
      const w = store.getState().workout;
      if (w) writeDraft(run(w));
    },
  });
  const commitTyped = plan.commitTyped;
  const live = (fn: () => void) => {
    commitTyped();
    fn();
  };
  const saveWorkout = (w: Workout) => {
    // An upsert, not INSERT OR REPLACE: REPLACE deletes without firing the delete trigger
    // that marks exercise stats stale (data/local.ts).
    db.sql.runSync(
      `INSERT INTO workouts (id, started_at, ended_at, doc, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET started_at = excluded.started_at, ended_at = excluded.ended_at,
         doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
      w.id,
      w.startedAt,
      w.endedAt,
      JSON.stringify(w),
      w.updatedAt,
    );
    enqueue(db, { entity: 'workout', id: w.id, op: 'upsert', doc: w, updatedAt: w.updatedAt });
  };

  /** One edit to a finished workout: saved, queued, and mirrored in the last plan if it is that one. */
  const editSaved = (workoutId: string, patch: Partial<Workout>) => {
    const row = db.sql.getFirstSync<{ doc: string }>('SELECT doc FROM workouts WHERE id = ?', workoutId);
    if (!row) return;
    const w: Workout = { ...(JSON.parse(row.doc) as Workout), ...patch, updatedAt: now() };
    db.write(() => saveWorkout(w));
    db.afterCommit(() => {
      const last = store.getState().lastPlan;
      if (last?.id === workoutId) store.setState({ lastPlan: { ...last, ...patch, updatedAt: w.updatedAt } });
    });
    db.changed('workouts', 'outbox');
    db.afterCommit(sync.kick);
  };

  const actions: ActiveWorkoutActions = {
    ...plan,
    start: (template, scheduled) =>
      live(() => {
        if (store.getState().workout) return; // one active workout at a time; resume instead
        const t = now();
        const workout: Workout = template
          ? workoutFromTemplate(template, {
              id: uuid(),
              now: t,
              scheduled: scheduled ?? null,
              resolve: (id) => {
                const ex = library.get(id);
                return ex && { name: ex.name, metrics: ex.metrics, setTypes: setTypesFor(ex.setTypes, ex.metrics), defaults: ex.defaults };
              },
            })
          : { id: uuid(), name: '', templateId: null, templateUpdatedAt: null, scheduled: null, startedAt: t, endedAt: null, note: '', bodyMassKg: null, records: [], audience: 'default', companions: [], updatedAt: t, exercises: [] };
        store.setState({ workout });
        flush(); // a just-started workout must survive an immediate kill
      }),
    setScheduled: (scheduled) => edit((w) => ({ ...w, scheduled })),
    completeSet: (instanceId, setId) => live(() => edit((w) => editSet(w, instanceId, setId, (s) => ({ ...s, doneAt: s.doneAt ?? now() })))),
    resetSet: (instanceId, setId) => live(() => edit((w) => editSet(w, instanceId, setId, (s) => ({ ...s, doneAt: null })))),
    rename: (name) => live(() => edit((w) => ({ ...w, name: name.slice(0, 80) }))),
    cancel: () =>
      live(() => {
        store.setState({ workout: null });
        flush();
      }),
    finish: (bodyMassKg) => {
      commitTyped();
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
      // The medals it earned, ranked once more against the log as it is now, and kept for good (ADR 0024).
      done.records = (o.rank ?? ((x, kg) => rankAgainstLog(db, library, x, kg)))(done, bodyMassKg ?? null).records;
      db.write(() => {
        saveWorkout(done);
        db.sql.runSync('DELETE FROM active_workout');
      });
      if (timer) clearTimeout(timer);
      timer = null;
      // The plan carries the saved version, so the recap can tell when an agent has changed it since.
      store.setState({ workout: null, lastPlan: { ...w, endedAt: t, updatedAt: t } });
      db.changed('workouts', 'outbox', 'active_workout');
      db.afterCommit(sync.kick);
      return done;
    },
    linkTemplate: (workoutId, templateId, templateUpdatedAt) => editSaved(workoutId, { templateId, templateUpdatedAt }),
    setSharing: (workoutId, sharing) =>
      store.getState().workout?.id === workoutId ? live(() => edit((w) => ({ ...w, ...sharing }))) : editSaved(workoutId, sharing),
  };

  return Object.assign(store, { actions });
}
