import type { WorkoutExercise } from '@swole/shared';
import { NoteField } from '../../ui/NoteField';
import type { PlanActions } from './planEdits';

/** The note of one exercise in a plan. */
export const ExerciseNote = ({ exercise: e, actions: a, ...field }: { exercise: WorkoutExercise; actions: PlanActions; label?: string; spotlight?: string }) => (
  <NoteField {...field} value={e.note} onType={(n) => a.typeNote(e.id, n)} onCommit={(n) => a.setNote(e.id, n)} placeholder="Seat height 4, slow negatives…" />
);
