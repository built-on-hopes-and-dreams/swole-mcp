import { router } from 'expo-router';
import { View } from 'react-native';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { Shelf, useShelfWidths } from '../../../../features/library/Shelf';
import { WorkoutTile } from '../../../../features/library/tiles';
import { useWorkoutCount, useWorkoutHistory } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PlannedList } from '../../../../ui/PlannedList';
import { Screen } from '../../../../ui/Screen';
import { TabHeader } from '../../../../ui/TabHeader';
import { TabBody } from '../../../../ui/TabSkeleton';
import { Body, Label } from '../../../../ui/Text';

/** How many finished workouts the shelf shows before See all. */
const WORKOUT_SHELF = 10;

/**
 * Where your training is heading (ADR 0045). Your finished workouts lead it, on a shelf like the
 * Library's: newest first, each card opens that workout, See all lists every one. The shelf reads
 * the local store, so a workout an agent logs or changes through MCP shows (and glows) as soon as
 * it syncs.
 */
export default function Progress() {
  return (
    <Screen>
      <TabHeader title="Progress" sub="Where your training is heading." />
      <TabBody tab="progress">
        <ProgressContent />
      </TabBody>
    </Screen>
  );
}

function ProgressContent() {
  const t = useTheme();
  const w = useShelfWidths();
  const workouts = useWorkoutHistory(WORKOUT_SHELF);
  const count = useWorkoutCount();
  return (
    <View style={{ gap: t.space.xl }}>
      <Shelf
        glyph="calendar"
        title="Workouts"
        count={count ? `${count} finished · newest first` : 'Finished workouts land here'}
        onSeeAll={() => router.push('/progress/workouts')}
        adding={<AgentAdding entity="workout" thing="a workout" />}
      >
        {workouts.length === 0 ? (
          <Body tone="muted" style={{ width: w.wide }}>
            Nothing logged yet. Finish a workout and it shows here.
          </Body>
        ) : (
          workouts.map((wk) => (
            <AgentRow key={wk.id} entity="workout" id={wk.id} style={{ flexDirection: 'row' }} radius={t.radius.md}>
              <WorkoutTile workout={wk} width={w.wide} onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: wk.id } })} />
            </AgentRow>
          ))
        )}
      </Shelf>
      <View style={{ gap: t.space.sm }}>
        <Label>Coming to this tab</Label>
        <PlannedList items={[{ title: 'Analysis', line: 'Volume, strength and trends over weeks' }]} />
      </View>
    </View>
  );
}
