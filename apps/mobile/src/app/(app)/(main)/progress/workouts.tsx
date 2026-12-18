import { useState } from 'react';
import { View } from 'react-native';
import { useWorkoutHistory } from '../../../../features/workout/history';
import { WorkoutList } from '../../../../features/workout/WorkoutList';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body } from '../../../../ui/Text';

const PAGE = 50;

/** Progress > Workouts: every finished workout, newest first. Tap one for every set of it. */
export default function WorkoutsPage() {
  const t = useTheme();
  const [limit, setLimit] = useState(PAGE);
  const workouts = useWorkoutHistory(limit + 1);
  const more = workouts.length > limit;
  return (
    <Screen>
      <PageHeader eyebrow="Progress" title="Workouts" sub="Everything you finished, newest first." />
      <AgentAdding entity="workout" thing="a workout" />
      {workouts.length === 0 ? (
        <Body tone="muted">Nothing logged yet. Finished workouts land here.</Body>
      ) : (
        <View style={{ gap: t.space.lg }}>
          <WorkoutList workouts={workouts.slice(0, limit)} />
          {more ? <GhostButton label="Show older" onPress={() => setLimit((n) => n + PAGE)} /> : null}
        </View>
      )}
    </Screen>
  );
}
