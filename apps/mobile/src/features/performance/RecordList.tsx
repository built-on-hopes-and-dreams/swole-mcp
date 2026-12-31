import { MedalRow } from './MedalRow';
import { View } from 'react-native';
import { perfMetric, recordAchievements, setLabels, setName, type MedalRecord, type ResolvedUnits, type Workout, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Label } from '../../ui/Text';
import { perfValueText } from './present';

/** "1 PR", "3 PRs": one per set or session total that holds a medal. */
export const prCount = (w: Pick<Workout, 'records'>) => {
  const n = recordAchievements(w.records).length;
  return `${n} ${n === 1 ? 'PR' : 'PRs'}`;
};

/** What a list of PRs reads: a workout of your own, or one a friend shared. */
export interface RecordsOf {
  records: readonly MedalRecord[];
  exercises: readonly { id: string; name: string; display?: WorkoutExercise['display']; sets: readonly Pick<WorkoutSet, 'id' | 'type'>[] }[];
}

/**
 * A finished workout's PRs (ADR 0024), one line each, gold first: medal, the exercise and which
 * set, and what it beat ("e1RM 117 kg · heaviest 105 kg"). Rows open the exercise's page when
 * `onOpen` is given. Nothing renders without records.
 */
export function RecordList({
  workout: w,
  units,
  limit,
  onOpen,
  alone,
}: {
  workout: RecordsOf;
  units: ResolvedUnits;
  /** Show at most this many (best first) and say how many more. */
  limit?: number;
  onOpen?: (exerciseId: string) => void;
  /** Of one exercise, named above it: each row says only which set. */
  alone?: boolean;
}) {
  const t = useTheme();
  const all = recordAchievements(w.records);
  if (all.length === 0) return null;
  const shown = limit ? all.slice(0, limit) : all;
  const instance = new Map(w.exercises.map((e) => [e.id, e]));
  return (
    <View style={{ gap: t.space.xs }}>
      {shown.map((a) => {
        const e = instance.get(a.exerciseInstanceId);
        const name = e?.name ?? 'Exercise';
        const i = e && a.setId ? e.sets.findIndex((s) => s.id === a.setId) : -1;
        const which = a.setId ? (e && i >= 0 ? setName(e.sets[i]!.type, setLabels(e.sets)[i]!) : 'A set') : 'All sets together';
        const what = a.records
          .slice(0, 3)
          // A figure its owner keeps back (their body weight is in it) is named without its number.
          .map((r) => [perfMetric(r.kind)?.short ?? r.kind, r.value === null ? null : perfValueText(r.kind, r.value, units, e)].filter(Boolean).join(' '))
          .join(' · ');
        return <MedalRow key={a.key} rank={a.rank} title={alone ? which : `${name} · ${which}`} detail={what} onPress={onOpen && (() => onOpen(a.exerciseId))} />;
      })}
      {limit && all.length > limit ? <Label>{`${all.length - limit} more on the workout's page`}</Label> : null}
    </View>
  );
}
