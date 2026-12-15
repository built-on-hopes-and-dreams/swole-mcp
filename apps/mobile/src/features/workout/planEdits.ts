import { setTypesFor, type ExercisePref, type MetricId, type SetTypeId, type SetValues, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import type { CatalogExercise } from '../exercises/types';
import { createTypingBuffer } from './typingBuffer';

/**
 * Editing a plan: the exercises and sets of the active workout or of a template being edited
 * (ADR 0023). One set of actions for both, so the same exercise card and set rows edit either.
 * Edits are pure functions of the document; each store decides how it saves.
 */

export type PlanDoc = { exercises: WorkoutExercise[] };

/** Everything the exercise card and set rows can change. */
export interface PlanActions {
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
  /**
   * Keystroke edits (ADR 0013). Buffered outside React state so typing never re-renders the
   * screen. Applied in one update on `commitTyped` (the keypad closed) and before every other
   * action, so ticking a set right after typing always sees the typed value. A pause in typing
   * hands the buffered result to `onIdle` (the store saves it to disk) without applying it.
   */
  typeValue: (instanceId: string, setId: string, metric: MetricId, si: number | null) => void;
  typeNote: (instanceId: string, note: string) => void;
  typeSetNote: (instanceId: string, setId: string, note: string) => void;
  /** Applies buffered keystrokes now (field blur/unmount). */
  commitTyped: () => void;
}

export function newSet(uuid: () => string, values: SetValues, from?: Pick<WorkoutSet, 'type' | 'restSec'>): WorkoutSet {
  return { id: uuid(), type: from?.type ?? 'main', values: { ...values }, restSec: from?.restSec ?? null, note: '', doneAt: null };
}

/** The user's settings for an exercise, if any (favourite, pinned note, units, default rest). */
export type PrefLookup = (exerciseId: string) => Pick<ExercisePref, 'units' | 'restSec'> | undefined;

/** Units the user saved for this exercise's columns: copied into the plan, so a logged workout keeps what it showed. */
export function preferredDisplay(ex: Pick<CatalogExercise, 'metrics'>, pref: ReturnType<PrefLookup>): WorkoutExercise['display'] {
  const out: WorkoutExercise['display'] = {};
  for (const m of ex.metrics) if (pref?.units[m]) out[m] = pref.units[m];
  return out;
}

export function exerciseFromCatalog(uuid: () => string, ex: CatalogExercise, pref?: ReturnType<PrefLookup>): WorkoutExercise {
  return {
    id: uuid(),
    exerciseId: ex.id,
    name: ex.name,
    metrics: [...ex.metrics],
    setTypes: setTypesFor(ex.setTypes, ex.metrics),
    display: preferredDisplay(ex, pref),
    note: '',
    sets: Array.from({ length: ex.defaultSetCount }, () => newSet(uuid, ex.defaults, { type: 'main', restSec: pref?.restSec ?? null })),
  };
}

const mapExercise = <D extends PlanDoc>(d: D, instanceId: string, fn: (e: WorkoutExercise) => WorkoutExercise): D => ({
  ...d,
  exercises: d.exercises.map((e) => (e.id === instanceId ? fn(e) : e)),
});
const mapSet = <D extends PlanDoc>(d: D, instanceId: string, setId: string, fn: (s: WorkoutSet) => WorkoutSet): D =>
  mapExercise(d, instanceId, (e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? fn(s) : s)) }));
const withValue = (metric: MetricId, si: number | null) => (s: WorkoutSet): WorkoutSet => {
  if (s.doneAt) return s; // done sets are locked
  const values = { ...s.values };
  if (si == null) delete values[metric];
  else values[metric] = si;
  return { ...s, values };
};

/**
 * Plan actions over a store. `edit` applies a change to the document (the store stamps and saves
 * it); every action but typing first applies buffered keystrokes, so it acts on what was typed.
 */
export function createPlanActions<D extends PlanDoc>({
  edit,
  uuid,
  prefs = () => undefined,
  onIdle,
  idleMs = 500,
}: {
  edit: (fn: (d: D) => D) => void;
  uuid: () => string;
  /** The user's saved units and default rest for an exercise, used when one is added or swapped in. */
  prefs?: PrefLookup;
  /** Typing paused: save `run(doc)` to disk without showing it. */
  onIdle?: (run: (d: D) => D) => void;
  idleMs?: number;
}): PlanActions {
  const typing = createTypingBuffer<D>({ apply: edit, onIdle, idleMs });
  const commitTyped = typing.commit;
  const ex = (instanceId: string, fn: (e: WorkoutExercise) => WorkoutExercise) => {
    commitTyped();
    edit((d) => mapExercise(d, instanceId, fn));
  };
  const set = (instanceId: string, setId: string, fn: (s: WorkoutSet) => WorkoutSet) => {
    commitTyped();
    edit((d) => mapSet(d, instanceId, setId, fn));
  };
  const doc = (fn: (d: D) => D) => {
    commitTyped();
    edit(fn);
  };
  return {
    addExercise: (c) => doc((d) => ({ ...d, exercises: [...d.exercises, exerciseFromCatalog(uuid, c, prefs(c.id))] })),
    replaceExercise: (instanceId, c) =>
      ex(instanceId, (e) => {
        const fresh = exerciseFromCatalog(uuid, c, prefs(c.id));
        // Keep the instance and the set ids (a template still knows them), the count, types the new
        // exercise offers and rests; values reset to the new exercise's defaults (columns may differ).
        // Units come from the new exercise's saved settings (its columns may differ), and so does the
        // rest of a set that had none: a rest the set already had stays.
        const savedRest = prefs(c.id)?.restSec ?? null;
        const keep = (t: SetTypeId) => (fresh.setTypes.includes(t) ? t : 'main');
        return {
          ...fresh,
          id: e.id,
          note: e.note,
          sets: e.sets.map((s) => ({ ...newSet(uuid, c.defaults, { type: keep(s.type), restSec: s.restSec ?? savedRest }), id: s.id, note: s.note })),
        };
      }),
    removeExercise: (instanceId) => doc((d) => ({ ...d, exercises: d.exercises.filter((e) => e.id !== instanceId) })),
    moveExercise: (instanceId, toIndex) =>
      doc((d) => {
        const list = [...d.exercises];
        const from = list.findIndex((e) => e.id === instanceId);
        if (from < 0) return d;
        const [item] = list.splice(from, 1);
        list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, item!);
        return { ...d, exercises: list };
      }),
    setNote: (instanceId, note) => ex(instanceId, (e) => ({ ...e, note })),
    setDisplayUnit: (instanceId, metric, unit) => ex(instanceId, (e) => ({ ...e, display: { ...e.display, [metric]: unit } })),
    addSet: (instanceId) =>
      ex(instanceId, (e) => {
        // A new set copies the last set: the usual "same again". After a warm-up, the next is a working set.
        const last = e.sets[e.sets.length - 1];
        const type = !last || last.type === 'warmup' || last.type === 'cooldown' ? 'main' : last.type;
        return { ...e, sets: [...e.sets, newSet(uuid, last?.values ?? {}, { type, restSec: last?.restSec ?? null })] };
      }),
    removeSet: (instanceId, setId) => ex(instanceId, (e) => ({ ...e, sets: e.sets.filter((s) => s.id !== setId) })),
    setSetType: (instanceId, setId, type) => set(instanceId, setId, (s) => ({ ...s, type })),
    setRest: (instanceId, setId, restSec) => set(instanceId, setId, (s) => ({ ...s, restSec })),
    setRestAll: (instanceId, restSec) => ex(instanceId, (e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, restSec })) })),
    setSetNote: (instanceId, setId, note) => set(instanceId, setId, (s) => ({ ...s, note })),
    setValue: (instanceId, setId, metric, si) => set(instanceId, setId, withValue(metric, si)),
    typeValue: (instanceId, setId, metric, si) => typing.type(`v:${setId}:${metric}`, (d) => mapSet(d, instanceId, setId, withValue(metric, si))),
    typeNote: (instanceId, note) => typing.type(`n:${instanceId}`, (d) => mapExercise(d, instanceId, (e) => ({ ...e, note }))),
    typeSetNote: (instanceId, setId, note) => typing.type(`s:${setId}`, (d) => mapSet(d, instanceId, setId, (s) => ({ ...s, note }))),
    commitTyped,
  };
}

/** Exported for the live store's own set edits (tick, reset). */
export const editSet = mapSet;
