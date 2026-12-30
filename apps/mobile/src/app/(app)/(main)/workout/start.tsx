import { TemplateRows } from '../../../../features/templates/TemplateLists';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useWorkoutActions, useRunningWorkout } from '../../../../features/workout/hooks';
import { useTemplates } from '../../../../features/templates/hooks';
import { TextButton } from '../../../../ui/TextButton';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { Heading } from '../../../../ui/Section';
import { Body } from '../../../../ui/Text';
import { AgentAdding } from '../../../../features/live/AgentAdding';

/**
 * Pick how to train: blank, which starts at once, or from a template, which is looked at first.
 */
export default function StartWorkout() {
  const t = useTheme();
  const actions = useWorkoutActions();
  const active = useRunningWorkout();
  const rows = useTemplates();

  const empty = () => {
    actions.start();
    router.replace('/workout/active');
  };

  return (
    <Screen title="Start a workout">
      {active ? (
        <View style={{ gap: t.space.sm }}>
          <NavList>
            <NavRow badge="play" detail="In progress" title={active.name} onPress={() => router.replace('/workout/active')} />
          </NavList>
        </View>
      ) : (
        <>
          <View>
            <NavList>
              <NavRow badge="plus" title="Empty workout" onPress={empty} />
            </NavList>
          </View>
          <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
            <Heading title="Templates" end={<TextButton label={rows.length ? 'See all' : 'New template'} onPress={() => router.push('/library/templates')} />} />
            <AgentAdding root="templates" thing="a template" />
            {rows.length ? <TemplateRows rows={rows} /> : <Body tone="muted">No templates yet</Body>}
          </View>
        </>
      )}
    </Screen>
  );
}
