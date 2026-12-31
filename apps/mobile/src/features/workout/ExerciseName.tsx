import { View } from 'react-native';
import type { ResolvedUnits, WorkoutExercise } from '@swole/shared';
import { Body, Label } from '../../ui/Text';
import { useTheme } from '../../theme/ThemeProvider';
import { ExercisePrs } from '../performance/ExercisePrs';
import { usePlanEditor } from './PlanContext';
import { setsLine } from './format';

/** An exercise's name on its card and, where a plan is read before it is started (`brief`), what its sets ask for under it. Beside it, the PRs it has earned. */
export function ExerciseName({ exercise: e, units }: { exercise: WorkoutExercise; units: ResolvedUnits }) {
  const line = usePlanEditor().brief ? setsLine(e, units) : '';
  const t = useTheme();
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <View style={{ flex: 1 }}>
        <Body weight="700" style={{ fontSize: t.type.cardValue }} numberOfLines={2}>
          {e.name}
        </Body>
        {line ? <Label style={{ fontVariant: ['tabular-nums'] }}>{line}</Label> : null}
      </View>
      <ExercisePrs exercise={e} units={units} />
    </View>
  );
}
