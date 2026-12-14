import { setTypesFor, type Workout, type WorkoutTemplate } from '@swole/shared';
import { bundledExercise } from '../exercises/catalog';

/**
 * DUMMY templates until the templates feature lands (create, save-as-template, routines).
 * Built from catalog defaults so the shape matches what real templates will hold.
 */
const make = (id: string, name: string, note: string, items: [exerciseId: string, sets: number][]): WorkoutTemplate => ({
  id,
  name,
  note,
  updatedAt: '2026-12-13T00:00:00.000Z',
  exercises: items.map(([exerciseId, sets]) => {
    const ex = bundledExercise(exerciseId)!;
    return {
      exerciseId,
      name: ex.name,
      metrics: [...ex.metrics],
      setTypes: setTypesFor(ex.setTypes, ex.metrics),
      sets: Array.from({ length: sets }, () => ({ type: 'main' as const, values: { ...ex.defaults }, restSec: 90 })),
    };
  }),
});

export const DUMMY_TEMPLATES: WorkoutTemplate[] = [
  make('tpl-push', 'Push', 'Chest, shoulders, triceps', [
    ['cat-bench', 4],
    ['cat-incline-dumbbell-bench-with-palms-facing-in', 3],
    ['cat-ohp', 3],
    ['cat-cable-seated-lateral-raise', 3],
    ['cat-triceps-pushdown', 3],
  ]),
  make('tpl-pull', 'Pull', 'Back and biceps', [
    ['cat-pullups-bodyweight', 4],
    ['cat-bent-over-barbell-row', 4],
    ['cat-lat-pulldown', 3],
    ['cat-face-pull', 3],
    ['cat-curl', 3],
  ]),
  make('tpl-legs', 'Legs', 'Quads, hamstrings, glutes', [
    ['cat-squat', 5],
    ['cat-rdl', 3],
    ['cat-leg-press', 3],
    ['cat-barbell-hip-thrust', 3],
  ]),
];

export const templateById = (id: string) => DUMMY_TEMPLATES.find((t) => t.id === id);

/**
 * "Update template" after a workout that drifted from it. In-memory only until templates are a
 * synced entity (ADR 0008 registry); then this becomes a local write + outbox like workouts.
 */
export function updateTemplateFrom(w: Workout): void {
  const i = DUMMY_TEMPLATES.findIndex((t) => t.id === w.templateId);
  if (i < 0) return;
  DUMMY_TEMPLATES[i] = {
    ...DUMMY_TEMPLATES[i]!,
    updatedAt: new Date().toISOString(),
    exercises: w.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      name: e.name,
      metrics: [...e.metrics],
      setTypes: [...e.setTypes],
      sets: e.sets.map((s) => ({ type: s.type, values: { ...s.values }, restSec: s.restSec })),
    })),
  };
}
