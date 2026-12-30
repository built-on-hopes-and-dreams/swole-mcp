import { createStore, type StoreApi } from 'zustand';
import { blockOf, blocksOf, commandUuid, exerciseOwner, localIsoTime, pastSessions, readNow, startedWorkout, toLibraryEntry, type LibraryEntry, type MetricId, type Notice, type ScheduledRef, type Template, type Workout } from '@swole/shared';
import type { Engine, RunOptions } from '../../data/engine';
import { notSaved, notSavedAs } from '../../ui/notice/notSaved';
import type { PlanLinkIds } from '../templates/templates';
import { keepEqual } from '../../lib/keepEqual';
import type { CatalogExercise } from '../exercises/types';
import { letGo } from '../media/queue';
import { roundRests, supersetIdOf, type PlanActions } from './planEdits';
import { WORKOUT_TABLES } from './read';

/**
 * The running workout (ADR 0047, build spec decision 21): rows like every workout, `ended_at` null,
 * so it survives a killed app and syncs as it goes. The store is the screen's view of those rows:
 * the workout read again whenever its tables change, every unchanged exercise and set keeping its
 * object (keepEqual), so memoised cards and rows re-render only for what moved (ADR 0046). Every
 * action is a command (start, add, swap, tick, finish…), run on the phone at once and synced.
 *
 * Keystrokes never run a command each (ADR 0013): typed values and notes wait in a buffer and are sent
 * when typing pauses, the field closes or any other action runs; a typed name shows at once and is
 * sent when typing pauses.
 */

/** Typed values, notes and the name are sent once typing pauses this long. */
const TYPING_IDLE_MS = 500;

export interface ActiveWorkoutState {
  workout: Workout | null;
  /** A start was asked for and hasn't landed yet: the workout screen waits rather than say none runs. */
  starting: boolean;
  /**
   * The last finished workout as it was planned (all sets, done or not), in memory only.
   * "Update template" compares against this, so skipping sets doesn't count as a change.
   */
  lastPlan: Workout | null;
  /**
   * The last version another writer (an agent, another phone) had stored of that workout when it
   * finished: once there is a newer one, the recap goes by the saved workout instead of the plan.
   * The echo of the phone's own commands never counts.
   */
  lastPlanForeign: number | null;
  /** What the last finish told the user (it ran past 24 hours and ended at its last set), for the recap. */
  finishNotice: { workoutId: string; message: string } | null;
}

export interface ActiveWorkoutActions extends PlanActions {
  /** Starts empty, or from a template (its exercises and sets, today's columns), maybe for a routine workout. */
  start: (template?: Template, scheduled?: ScheduledRef | null) => void;
  /** The workout `start` would make now, today's targets worked out, with nothing started. Null when the template isn't on the phone or was deleted. */
  preview: (template: Template) => Workout | null;
  /** Resolves once the tick is saved and in the workout: true, or false when it was done already or refused. */
  completeSet: (instanceId: string, setId: string) => Promise<boolean>;
  resetSet: (instanceId: string, setId: string) => void;
  /** A set that was timed (ADR 0071): its time is written into it and it is done, as of `atMs`. */
  logTime: (instanceId: string, setId: string, sec: number, atMs: number) => Promise<boolean>;
  rename: (name: string) => void;
  cancel: () => void;
  /**
   * Finishes it: only done sets stay, its body weight is the latest weigh-in, medals are worked out
   * (finish_workout). Resolves with the finished workout, or null when it can't (no name).
   */
  finish: () => Promise<Workout | null>;
  /** Who may see a workout and which friends trained with it (ADR 0029): the running one or a finished one. */
  setSharing: (workoutId: string, sharing: Partial<Pick<Workout, 'audience' | 'companions'>>) => void;
  /**
   * The last finished workout now counts as started from this template (save as / update template):
   * its plan takes the template rows each exercise and set became, so it compares as unchanged.
   */
  planLinked: (workoutId: string, templateId: string, links: PlanLinkIds) => void;
}

export type ActiveWorkoutStore = StoreApi<ActiveWorkoutState> & {
  actions: ActiveWorkoutActions;
  /** The user's scope ended (sign-out, its screens gone): what was typed is sent, and the store hears the engine and the app no more. */
  dispose: () => void;
};

/** The running workout's rows (the newest, if two devices each started one), or null. */
export function readRunning(engine: Engine): Workout | null {
  const [row] = engine.read('workouts', { ended_at: null }, [
    ['started_at', 'desc'],
    ['id', 'desc'],
  ], 1);
  return row ? (engine.aggregate('workout', { id: String(row.id) })?.value ?? null) : null;
}

/**
 * The workout start_workout will make, read from the mirror synchronously with the ids the command
 * makes under `changeId` (build spec §7.2), so the workout screen shows it on its first frame (ADR 0003).
 * Null when the template isn't on the phone or was deleted: start_workout would be refused, so nothing starts.
 */
function optimisticStart(engine: Engine, changeId: string, startedAt: string, template: Template | undefined, scheduled: ScheduledRef | null): Workout | null {
  const tpl = template ? engine.aggregate('template', { id: template.id }) : null;
  if (template && (!tpl || tpl.root.archived_at != null)) return null;
  const library = new Map<string, LibraryEntry>();
  for (const id of new Set(tpl?.value.exercises.map((e) => e.exerciseId) ?? [])) {
    const e = engine.aggregate('exercise', { id }, exerciseOwner(id));
    if (e) library.set(id, toLibraryEntry(e, engine.aggregate('exercise_preference', { exercise_id: id })));
  }
  let n = 0;
  // What was done before of the exercises whose rule sets today's targets: read here as the command reads it.
  const past = (e: LibraryEntry['exercise']) => readNow(pastSessions(e.id, { startedAt, metrics: e.metrics }), (q) => engine.read(q.table, q.where, q.order, q.limit));
  return startedWorkout({ name: '', scheduled }, { startedAt, uuid: () => commandUuid(changeId, ++n), template: tpl, library, past });
}

/** RN-free so node tests can drive it: the caller hands in the engine and a way to hear the app went to the background (returns stop). */
export function createActiveWorkoutStore(engine: Engine, o: { onBackground?: (fn: () => void) => () => void } = {}): ActiveWorkoutStore {
  const store = createStore<ActiveWorkoutState>(() => ({ workout: readRunning(engine), starting: false, lastPlan: null, lastPlanForeign: null, finishNotice: null }));
  /** A typed name not sent yet: shown over the stored one. */
  let typedName: { workoutId: string; name: string } | null = null;
  /** The workout a start in flight will make, shown until its rows land. */
  let pendingStart: Workout | null = null;

  const refresh = () => {
    const read = readRunning(engine) ?? pendingStart;
    const next = read && typedName?.workoutId === read.id ? { ...read, name: typedName.name } : read;
    const prev = store.getState().workout;
    const kept = prev && next ? keepEqual(prev, next) : next;
    if (kept !== prev) store.setState({ workout: kept });
  };
  const unsubscribe = engine.subscribe(WORKOUT_TABLES, refresh);

  const run = (command: string, input: unknown, o2?: RunOptions) => engine.run(command, input, o2).catch(notSavedAs(command));
  const current = () => store.getState().workout;
  /** The last plan with a change of the phone's own made to the saved workout. */
  const keepLastPlan = (workoutId: string, patch: Partial<Workout>) => {
    const last = store.getState().lastPlan;
    if (last?.id === workoutId) store.setState({ lastPlan: { ...last, ...patch } });
  };
  const setOf = (instanceId: string, setId: string) => current()?.exercises.find((e) => e.id === instanceId)?.sets.find((s) => s.id === setId);

  // ── typing (ADR 0013) ──
  const typed = new Map<string, () => void>();
  let idle: ReturnType<typeof setTimeout> | null = null;
  const sendName = () => {
    if (!typedName) return;
    const { workoutId, name } = typedName;
    void run('update_workout_details', { workoutId, name }).finally(() => {
      if (typedName?.workoutId === workoutId && typedName.name === name) typedName = null;
    });
  };
  const commitTyped = () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const fns = [...typed.values()];
    typed.clear();
    for (const fn of fns) fn();
    sendName();
  };
  const type = (key: string, fn: () => void) => {
    typed.delete(key); // re-insert: order follows the last edit
    typed.set(key, fn);
    if (idle) clearTimeout(idle);
    idle = setTimeout(commitTyped, TYPING_IDLE_MS);
  };
  const stopBackground = o.onBackground?.(commitTyped);
  /** Every action but typing sends what was typed first, so it acts on what was typed. */
  const act = <T,>(fn: () => T): T => {
    commitTyped();
    return fn();
  };
  /** Whether it was saved; a refusal is said, as everywhere. */
  const saved = (command: string, done: Promise<unknown>) => done.then(() => true, (e: unknown) => (notSaved(command, e), false));

  const setValue = (instanceId: string, setId: string, metric: MetricId, si: number | null) => {
    const s = setOf(instanceId, setId);
    if (!s || s.doneAt) return; // done sets are locked
    void run('update_workout_set', si == null ? { setId, clear: [metric] } : { setId, values: { [metric]: si } });
  };

  const plan: PlanActions = {
    addExercise: (ex: CatalogExercise, supersetWith) =>
      act(() => {
        const w = current();
        if (!w) return;
        const b = supersetWith ? blockOf(w.exercises, supersetWith) : undefined;
        if (!b) return void run('add_workout_exercise', { workoutId: w.id, exerciseId: ex.id });
        const groupId = engine.uuid();
        void engine
          .run<{ instanceId: string }>('add_workout_exercise', { workoutId: w.id, exerciseId: ex.id, afterId: b.exercises.at(-1)!.id }, { groupId })
          .then(({ output }) => engine.run('set_workout_superset', { workoutId: w.id, instanceIds: [...b.exercises.map((e) => e.id), output.instanceId], ...(b.superset ? { supersetId: b.key } : {}) }, { groupId }))
          .catch(notSavedAs('adding to a superset'));
      }),
    replaceExercise: (instanceId, ex) => act(() => void run('replace_workout_exercise', { instanceId, exerciseId: ex.id })),
    removeExercise: (instanceId) => act(() => void run('remove_workout_exercise', { instanceId })),
    moveExercise: (instanceId, toIndex) =>
      act(() => {
        const list = blocksOf(current()?.exercises ?? []).filter((b) => b.exercises.every((e) => e.id !== instanceId));
        const at = Math.max(0, Math.min(list.length, toIndex));
        void run('move_workout_exercise', { instanceId, afterId: at === 0 ? null : list[at - 1]!.exercises[0]!.id });
      }),
    setSuperset: (instanceIds, setIds, of = instanceIds[0]!) =>
      act(() => {
        const w = current();
        if (!w) return;
        const supersetId = supersetIdOf(w.exercises, of) ?? engine.uuid();
        void run('set_workout_superset', { workoutId: w.id, instanceIds: [...instanceIds], ...(setIds ? { setIds: [...setIds] } : {}), supersetId });
      }),
    splitSuperset: (instanceId) => act(() => void run('split_workout_superset', { instanceId })),
    addRound: (instanceId) => act(() => void run('add_workout_round', { instanceId })),
    setRoundRest: (instanceId, restSec) =>
      act(() => {
        const rests = [...roundRests(current()?.exercises ?? [], instanceId, restSec)];
        void engine.runAll(rests.map(([setId, sec]) => ({ name: 'update_workout_set', input: { setId, restSec: sec } })), { groupId: engine.uuid() }).catch(notSavedAs('update_workout_set'));
      }),
    setNote: (instanceId, note) => act(() => void run('update_workout_exercise', { instanceId, note })),
    setDisplayUnit: (instanceId, metric, unit) => act(() => void run('update_workout_exercise', { instanceId, display: { [metric]: unit } })),
    addSet: (instanceId) => act(() => void run('add_workout_set', { instanceId })),
    removeSet: (_instanceId, setId) => act(() => void run('remove_workout_set', { setId })),
    setSetType: (_instanceId, setId, type) => act(() => void run('update_workout_set', { setId, type })),
    setRest: (_instanceId, setId, restSec) => act(() => void run('update_workout_set', { setId, restSec })),
    setRestAll: (instanceId, restSec) =>
      act(() => {
        const sets = current()?.exercises.find((e) => e.id === instanceId)?.sets ?? [];
        void engine.runAll(sets.map((x) => ({ name: 'update_workout_set', input: { setId: x.id, restSec } })), { groupId: engine.uuid() }).catch(notSavedAs('update_workout_set'));
      }),
    setSetNote: (_instanceId, setId, note) => act(() => void run('update_workout_set', { setId, note })),
    setValue: (instanceId, setId, metric, si) => act(() => setValue(instanceId, setId, metric, si)),
    typeValue: (instanceId, setId, metric, si) => type(`v:${setId}:${metric}`, () => setValue(instanceId, setId, metric, si)),
    typeNote: (instanceId, note) => type(`n:${instanceId}`, () => void run('update_workout_exercise', { instanceId, note })),
    typeSetNote: (_instanceId, setId, note) => type(`s:${setId}`, () => void run('update_workout_set', { setId, note })),
    commitTyped,
  };

  const actions: ActiveWorkoutActions = {
    ...plan,
    preview: (template) => optimisticStart(engine, engine.uuid(), localIsoTime(engine.now()), template, null),
    start: (template, scheduled) =>
      act(() => {
        if (current() || store.getState().starting) return; // one running workout at a time; resume instead
        const changeId = engine.uuid();
        // At the phone's own offset: the workout's day, and every later time of it, are local (atWorkoutOffset).
        const startedAt = localIsoTime(engine.now());
        const preview = optimisticStart(engine, changeId, startedAt, template, scheduled ?? null);
        // No preview: the template isn't on the phone or was deleted, so the start would be refused. Nothing starts, and the screen never waits on it blank.
        if (!preview) return notSaved('start_workout', new Error(`No template with id ${template?.id} on this phone`));
        pendingStart = preview;
        store.setState({ starting: true, workout: pendingStart });
        void run('start_workout', { templateId: template?.id ?? null, scheduled: scheduled ?? null, startedAt }, { changeId }).finally(() => {
          pendingStart = null;
          store.setState({ starting: false });
          refresh(); // the stored rows, or none if the phone refused the start
        });
      }),
    completeSet: (instanceId, setId) =>
      act(() => {
        if (setOf(instanceId, setId)?.doneAt) return Promise.resolve(false);
        return saved('complete_workout_set', engine.run('complete_workout_set', { setId, done: true }));
      }),
    resetSet: (_instanceId, setId) => act(() => void run('complete_workout_set', { setId, done: false })),
    logTime: (instanceId, setId, sec, atMs) =>
      act(() => {
        const s = setOf(instanceId, setId);
        if (!s || s.doneAt) return Promise.resolve(false);
        const steps = [
          { name: 'update_workout_set', input: { setId, values: { duration: sec } } },
          { name: 'complete_workout_set', input: { setId, done: true, doneAt: localIsoTime(new Date(atMs)) } },
        ];
        return saved('timing a set', engine.runAll(steps, { groupId: engine.uuid() }));
      }),
    rename: (name) => {
      const w = current();
      if (!w) return;
      typedName = { workoutId: w.id, name: name.slice(0, 80) };
      store.setState({ workout: { ...w, name: typedName.name } });
      if (idle) clearTimeout(idle);
      idle = setTimeout(commitTyped, TYPING_IDLE_MS);
    },
    cancel: () =>
      act(() => {
        const w = current();
        if (!w) return;
        const media = engine.read('workout_media', { workout_id: w.id }).map((m) => String(m.id));
        letGo(engine.drafts, media);
        void saved('discard_workout', engine.run('discard_workout', { workoutId: w.id })).then((ok) => ok || letGo(engine.drafts, media, false));
      }),
    finish: async () => {
      commitTyped();
      try {
        // A set just ticked, typed or timed is on its way: the plan kept for the recap has it too.
        await engine.settled();
        const w = current();
        if (!w || !w.name.trim()) return null; // a saved workout always has a name
        const r = await engine.run<{ notices: Notice[] }>('finish_workout', { workoutId: w.id, name: w.name.trim() });
        const saved = engine.aggregate('workout', { id: w.id })?.value ?? null;
        const notice = r.notices.find((n) => n.code === 'ended_at_last_set');
        // The plan carries the saved version, so the recap can tell when an agent has changed it since.
        store.setState({
          lastPlan: saved ? { ...w, name: saved.name, endedAt: saved.endedAt, updatedAt: saved.updatedAt } : null,
          lastPlanForeign: engine.foreignVersion('workouts', { id: w.id })?.version ?? null,
          // Said in the phone's words: the notice's own message carries a raw timestamp for agents.
          finishNotice: notice
            ? {
                workoutId: w.id,
                message: saved?.exercises.length
                  ? 'It ran for more than 24 hours, so it ends at its last done set.'
                  : 'It ran for more than 24 hours with no set done, so it ends 24 hours after it started.',
              }
            : null,
        });
        return saved;
      } catch (e) {
        notSaved('finish_workout', e);
        return null;
      }
    },
    setSharing: (workoutId, sharing) =>
      act(() => {
        void run('update_workout_details', { workoutId, ...sharing }).then(() => keepLastPlan(workoutId, sharing));
      }),
    planLinked: (workoutId, templateId, links) => {
      const last = store.getState().lastPlan;
      if (last?.id !== workoutId) return;
      keepLastPlan(workoutId, {
        templateId,
        exercises: last.exercises.map((e) => ({
          ...e,
          templateExerciseId: links.exercises[e.id] ?? null,
          sets: e.sets.map((x) => ({ ...x, templateSetId: links.sets[x.id] ?? null })),
        })),
      });
    },
  };

  return Object.assign(store, {
    actions,
    dispose: () => {
      commitTyped();
      unsubscribe();
      stopBackground?.();
    },
  });
}
