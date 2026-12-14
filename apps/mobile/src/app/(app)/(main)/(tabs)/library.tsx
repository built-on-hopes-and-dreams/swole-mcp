import { router } from 'expo-router';
import { View } from 'react-native';
import { useExercises, useFavorites } from '../../../../features/exercises/catalog';
import { useTemplates } from '../../../../features/templates/hooks';
import { useWorkoutCount } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Masthead } from '../../../../ui/Masthead';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PlannedList } from '../../../../ui/PlannedList';
import { Screen } from '../../../../ui/Screen';
import { Body, Display, Label } from '../../../../ui/Text';

/** Everything you train from: exercises, templates, and the workouts you finished. Routines come later. */
export default function Library() {
  const t = useTheme();
  const all = useExercises();
  const favorites = useFavorites().size;
  const yours = all.filter((e) => e.custom).length;
  const templates = useTemplates().length;
  const workouts = useWorkoutCount();
  const value = [`${all.length} exercises`, yours ? `${yours} yours` : null, favorites ? `${favorites} favourites` : null].filter(Boolean).join(' · ');
  return (
    <Screen>
      <Masthead />
      <View style={{ marginTop: t.space.xl, marginBottom: t.space.xl, gap: t.space.sm }}>
        <Display size={32}>Library</Display>
        <Body tone="muted">Everything you train from.</Body>
      </View>
      <NavList>
        <NavRow label="Exercises" value={value} onPress={() => router.push('/library/exercises')} />
        <NavRow label="Templates" value={templates ? `${templates} saved` : 'Save a plan, start it in one tap'} onPress={() => router.push('/library/templates')} />
        <NavRow label="Workouts" value={workouts ? `${workouts} finished` : 'Your finished workouts'} onPress={() => router.push('/library/workouts')} />
      </NavList>
      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>Coming to this tab</Label>
        <PlannedList
          items={[
            { title: 'Routines', line: 'Weekly plans built from templates' },
          ]}
        />
      </View>
    </Screen>
  );
}
