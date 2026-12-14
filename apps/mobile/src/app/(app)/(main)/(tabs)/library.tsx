import { router } from 'expo-router';
import { View } from 'react-native';
import { useExercises, useFavorites } from '../../../../features/exercises/catalog';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Masthead } from '../../../../ui/Masthead';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PlannedList } from '../../../../ui/PlannedList';
import { Screen } from '../../../../ui/Screen';
import { Body, Display, Label } from '../../../../ui/Text';

/** Everything you train from. Exercises is live; templates and routines come later. */
export default function Library() {
  const t = useTheme();
  const all = useExercises();
  const favorites = useFavorites().size;
  const yours = all.filter((e) => e.custom).length;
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
      </NavList>
      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>Coming to this tab</Label>
        <PlannedList
          items={[
            { title: 'Templates', line: 'Saved workouts to start in one tap' },
            { title: 'Routines', line: 'Weekly plans built from templates' },
          ]}
        />
      </View>
    </Screen>
  );
}
