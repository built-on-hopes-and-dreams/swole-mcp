import { router } from 'expo-router';
import { View } from 'react-native';
import { useWorkoutActions, useActiveWorkout } from '../../../../features/workout/hooks';
import { DUMMY_TEMPLATES } from '../../../../features/workout/templates';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';

/** Pick how to train: blank, or from a template (summary first). Routines will add "Today" on top. */
export default function StartWorkout() {
  const t = useTheme();
  const actions = useWorkoutActions();
  const active = useActiveWorkout((s) => s.workout);

  const empty = () => {
    actions.start();
    router.replace('/workout/active');
  };

  return (
    <Screen>
      <PageHeader eyebrow="Start" title="Train" sub="Pick a template or start empty and add as you go." />
      {active ? (
        <View style={{ gap: t.space.sm }}>
          <Body tone="accent">You have a workout running. Finish or cancel it to start another.</Body>
          <NavList>
            <NavRow label="In progress" value={active.name} onPress={() => router.replace('/workout/active')} />
          </NavList>
        </View>
      ) : (
        <>
          <View>
            <NavList>
              <NavRow label="Blank" value="Empty workout" onPress={empty} />
            </NavList>
          </View>
          <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
            <Label>Templates</Label>
            <NavList>
              {DUMMY_TEMPLATES.map((tpl) => (
                <NavRow
                  key={tpl.id}
                  label={`${tpl.exercises.length} exercises · ${tpl.exercises.reduce((n, e) => n + e.sets.length, 0)} sets`}
                  value={tpl.name}
                  onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: tpl.id } })}
                />
              ))}
            </NavList>
          </View>
        </>
      )}
    </Screen>
  );
}
