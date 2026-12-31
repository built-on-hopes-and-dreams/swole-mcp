import { perfMetric, type RecordBest, type ResolvedUnits } from '@swole/shared';
import { Medal } from '../../ui/Medal';
import { NavList, NavRow } from '../../ui/NavRow';
import type { ExerciseLibrary } from '../exercises/library';
import { exerciseGlyph } from '../exercises/present';
import { perfValueText } from '../performance/present';

/** Someone's PRs: a row an exercise, each of its records with its own name and figure. `onCompare`: beside yours (S10). */
export function RecordRows({ records, library, units, onCompare }: { records: readonly RecordBest[]; library: Pick<ExerciseLibrary, 'get'>; units: ResolvedUnits; onCompare?: (exerciseId: string) => void }) {
  const byExercise = new Map<string, { name: string; facts: { label: string; value: string }[] }>();
  for (const b of records) {
    const row = byExercise.get(b.exerciseId) ?? byExercise.set(b.exerciseId, { name: b.exerciseName, facts: [] }).get(b.exerciseId)!;
    row.facts.push({ label: perfMetric(b.kind)?.short ?? b.kind, value: perfValueText(b.kind, b.value, units) });
  }
  return (
    <NavList>
      {[...byExercise].map(([id, row]) => (
        <NavRow
          key={id}
          badge={exerciseGlyph(library.get(id))}
          accessory={<Medal rank={1} size={20} />}
          accessoryLabel="gold medal"
          title={row.name}
          facts={row.facts}
          hint={onCompare && 'Compare with yours'}
          onPress={onCompare && (() => onCompare(id))}
        />
      ))}
    </NavList>
  );
}
