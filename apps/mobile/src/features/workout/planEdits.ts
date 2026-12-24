import { blockOf, nextSetType, replacedExercise, roundEnds, setTypesFor, tidySupersets, usableUnits, withBlockMoved, withSuperset, withoutExercise, withoutSet, withoutSuperset, type ExercisePref, type MetricId, type SetTypeId, type SetValues, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import type { CatalogExercise } from '../exercises/types';
import { createTypingBuffer } from './typingBuffer';

/**
 * Editing a plan (ADR 0023): one set of actions for the running workout and for a template being
 * edited, so the same exercise card and set rows edit either. The running workout runs each action as
 * a command (active.ts); a template editor edits its draft with the pure document edits below and
 * sends the difference when it saves (templates.ts, `templateEdits`).
 */

export type PlanDoc = { exercises: WorkoutExercise[] };

/** Everything the exercise card and set rows can change. */
export interface PlanActions {
  /** Adds it at the end, or into the superset (or beside the exercise) `supersetWith` stands in. */
  addExercise: (ex: CatalogExercise, supersetWith?: string) => void;
  replaceExercise: (instanceId: string, ex: CatalogExercise) => void;
  removeExercise: (instanceId: string) => void;
  /** To a place among the plan's blocks: a superset moves whole and counts as one. */
  moveExercise: (instanceId: string, toIndex: number) => void;
  /**
   * Puts exercises in one superset, in this order (ADR 0070), or changes the one the first of them is in
   * already; `setIds` is the order of all their sets, left out: as they were, or round by round.
   */
  setSuperset: (instanceIds: readonly string[], setIds?: readonly string[]) => void;
  /** Every exercise of it by itself again. */
  splitSuperset: (instanceId: string) => void;
  /** One more set of each of the superset's exercises. */
  addRound: (instanceId: string) => void;
  /** The rest after each round of the superset. */
  setRoundRest: (instanceId: string, restSec: number | null) => void;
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
  return { id: uuid(), type: from?.type ?? 'main', values: { ...values }, restSec: from?.restSec ?? null, note: '', doneAt: null, templateSetId: null, turn: null };
}

/** The user's settings for an exercise, if any (favourite, pinned note, units, default rest). */
export type PrefLookup = (exerciseId: string) => Pick<ExercisePref, 'units' | 'restSec'> | undefined;

/** Units the user saved for this exercise's columns: copied into the plan, so a logged workout keeps what it showed. */
export function preferredDisplay(ex: Pick<CatalogExercise, 'metrics'>, pref: ReturnType<PrefLookup>): WorkoutExercise['display'] {
  return pref ? usableUnits(pref.units, ex.metrics) : {};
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
    templateExerciseId: null,
    supersetId: null,
    progression: null,
    sets: Array.from({ length: ex.defaultSetCount }, () => newSet(uuid, ex.defaults, { type: 'main', restSec: pref?.restSec ?? null })),
  };
}

/** The superset a change to these exercises is about: the one the first of them is in. */
export function supersetIdFor(exercises: readonly WorkoutExercise[], instanceIds: readonly string[]): string | null {
  const b = instanceIds.map((id) => blockOf(exercises, id)).find((x) => x?.superset);
  return b?.key ?? null;
}

/** What each set of a superset rests, with this rest after every round. */
export function roundRests(exercises: readonly WorkoutExercise[], instanceId: string, restSec: number | null): Map<string, number | null> {
  const turns = blockOf(exercises, instanceId)?.turns ?? [];
  const ends = new Set(roundEnds(turns).map((s) => s.id));
  return new Map(turns.map((x) => [x.set.id, ends.has(x.set.id) ? restSec : null]));
}

/** A new set copies the last set: the usual "same again". After a warm-up, the next is a working set. */
function withNewSet(exercises: readonly WorkoutExercise[], instanceId: string, uuid: () => string): WorkoutExercise[] {
  return tidySupersets(
    exercises.map((e) => {
      if (e.id !== instanceId) return e;
      const last = e.sets.at(-1);
      return { ...e, sets: [...e.sets, newSet(uuid, last?.values ?? {}, { type: nextSetType(last?.type) as SetTypeId, restSec: last?.restSec ?? null })] };
    }),
  );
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
    addExercise: (c, supersetWith) =>
      doc((d) => {
        const e = exerciseFromCatalog(uuid, c, prefs(c.id));
        const exercises = [...d.exercises, e];
        const b = supersetWith ? blockOf(d.exercises, supersetWith) : undefined;
        return { ...d, exercises: b ? withSuperset(exercises, { id: b.superset ? b.key : uuid(), instanceIds: [...b.exercises.map((x) => x.id), e.id] }) : exercises };
      }),
    replaceExercise: (instanceId, c) =>
      // The same swap the running workout's command makes (shared `replacedExercise`).
      ex(instanceId, (e) => replacedExercise(e, { exercise: c, own: c.custom, deleted: c.deleted, version: null, pref: prefs(c.id) as ExercisePref | undefined })),
    removeExercise: (instanceId) => doc((d) => ({ ...d, exercises: withoutExercise(d.exercises, instanceId) })),
    moveExercise: (instanceId, toIndex) =>
      doc((d) => ({ ...d, exercises: withBlockMoved(d.exercises, instanceId, toIndex) })),
    setSuperset: (instanceIds, setIds) =>
      doc((d) => ({ ...d, exercises: withSuperset(d.exercises, { id: supersetIdFor(d.exercises, instanceIds) ?? uuid(), instanceIds, setIds }) })),
    splitSuperset: (instanceId) => doc((d) => ({ ...d, exercises: withoutSuperset(d.exercises, instanceId) })),
    addRound: (instanceId) =>
      doc((d) => {
        let exercises = d.exercises;
        for (const m of blockOf(exercises, instanceId)?.exercises ?? []) exercises = withNewSet(exercises, m.id, uuid);
        return { ...d, exercises };
      }),
    setRoundRest: (instanceId, restSec) =>
      doc((d) => {
        const rests = roundRests(d.exercises, instanceId, restSec);
        return { ...d, exercises: d.exercises.map((e) => (e.sets.some((s) => rests.has(s.id)) ? { ...e, sets: e.sets.map((s) => ({ ...s, restSec: rests.get(s.id) ?? null })) } : e)) };
      }),
    setNote: (instanceId, note) => ex(instanceId, (e) => ({ ...e, note })),
    setDisplayUnit: (instanceId, metric, unit) => ex(instanceId, (e) => ({ ...e, display: { ...e.display, [metric]: unit } })),
    addSet: (instanceId) => doc((d) => ({ ...d, exercises: withNewSet(d.exercises, instanceId, uuid) })),
    removeSet: (_instanceId, setId) => doc((d) => ({ ...d, exercises: withoutSet(d.exercises, setId) })),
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
