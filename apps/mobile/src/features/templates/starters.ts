import { setTypesFor, type Template } from '@swole/shared';
import { bundledExercise } from '../exercises/catalog';

/**
 * Starter plans offered while the user has no templates of their own. Not stored: picking one
 * opens it in the editor as a new template (fresh ids), so the user saves their own copy.
 */
export interface Starter {
  key: string;
  name: string;
  note: string;
  exercises: Template['exercises'];
}

const make = (key: string, name: string, note: string, items: [exerciseId: string, sets: number][]): Starter => ({
  key,
  name,
  note,
  exercises: items.flatMap(([exerciseId, sets], i) => {
    const ex = bundledExercise(exerciseId);
    if (!ex) return [];
    return [
      {
        id: `${key}-${i}`,
        exerciseId,
        name: ex.name,
        metrics: [...ex.metrics],
        setTypes: setTypesFor(ex.setTypes, ex.metrics),
        display: {},
        note: '',
        templateExerciseId: null,
        sets: Array.from({ length: sets }, (_, j) => ({ id: `${key}-${i}-${j}`, type: 'main' as const, values: { ...ex.defaults }, restSec: 90, note: '', doneAt: null, templateSetId: null })),
      },
    ];
  }),
});

export const STARTERS: readonly Starter[] = [
  make('push', 'Push', 'Chest, shoulders, triceps', [
    ['cat-bench', 4],
    ['cat-incline-dumbbell-bench-with-palms-facing-in', 3],
    ['cat-ohp', 3],
    ['cat-cable-seated-lateral-raise', 3],
    ['cat-triceps-pushdown', 3],
  ]),
  make('pull', 'Pull', 'Back and biceps', [
    ['cat-pullups-bodyweight', 4],
    ['cat-bent-over-barbell-row', 4],
    ['cat-lat-pulldown', 3],
    ['cat-face-pull', 3],
    ['cat-curl', 3],
  ]),
  make('legs', 'Legs', 'Quads, hamstrings, glutes', [
    ['cat-squat', 5],
    ['cat-rdl', 3],
    ['cat-leg-press', 3],
    ['cat-barbell-hip-thrust', 3],
  ]),
];

/** A starter as editor input: the editor gives it fresh ids (the starter's own aren't UUIDs). */
export const starterSeed = (s: Starter, uuid: () => string): Pick<Template, 'name' | 'note' | 'exercises'> => ({
  name: s.name,
  note: s.note,
  exercises: s.exercises.map((e) => ({ ...e, id: uuid(), sets: e.sets.map((x) => ({ ...x, id: uuid(), values: { ...x.values } })) })),
});
