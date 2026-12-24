import { setTypesFor, type Template } from '@swole/shared';
import { bundledExercise } from '../exercises/bundled';

/**
 * Starter plans offered while the user has no templates of their own (ADR 0023). Not stored, and not
 * templates: picking one opens it in the editor as a new template (fresh ids), so the user saves
 * their own copy. Screens never read these directly: they read `useTemplateChoices` (choices.ts),
 * which offers them only while there are no saved templates.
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
        supersetId: null,
        progression: null,
        sets: Array.from({ length: sets }, (_, j) => ({ id: `${key}-${i}-${j}`, type: 'main' as const, values: { ...ex.defaults }, restSec: 90, note: '', doneAt: null, templateSetId: null, turn: null })),
      },
    ];
  }),
});

let made: readonly Starter[] | null = null;

/** The starter plans, made from the bundled catalogue the first time they are asked for (not at import). */
export function starters(): readonly Starter[] {
  made ??= [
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
  return made;
}

/** A starter as editor input: the editor gives it fresh ids (the starter's own aren't UUIDs). */
export const starterSeed = (s: Starter, uuid: () => string): Pick<Template, 'name' | 'note' | 'exercises'> => ({
  name: s.name,
  note: s.note,
  exercises: s.exercises.map((e) => ({ ...e, id: uuid(), sets: e.sets.map((x) => ({ ...x, id: uuid(), values: { ...x.values } })) })),
});
