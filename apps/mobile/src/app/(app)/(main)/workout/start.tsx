import { router } from 'expo-router';
import { View } from 'react-native';
import { useWorkoutActions, useRunningWorkout } from '../../../../features/workout/hooks';
import { planSummary } from '../../../../features/templates/format';
import { useTemplates } from '../../../../features/templates/hooks';
import { TextButton } from '../../../../ui/TextButton';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { AgentRow } from '../../../../features/live/AgentRow';
import { AgentAdding } from '../../../../features/live/AgentAdding';

/** Pick how to train: blank, or from a template (summary first). Routines will add "Today" on top. */
export default function StartWorkout() {
  const t = useTheme();
  const actions = useWorkoutActions();
  const active = useRunningWorkout();
  const templates = useTemplates();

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
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Label>Templates</Label>
              <TextButton label={templates.length ? 'Manage' : 'New template'} onPress={() => router.push('/library/templates')} />
            </View>
            <AgentAdding entity="template" thing="a template" />
            {templates.length === 0 ? (
              <Body tone="muted">No templates yet. Make one in Library, or finish this workout and keep it as one.</Body>
            ) : (
              <NavList>
                {templates.map(({ template: tpl }) => (
                  <AgentRow key={tpl.id} entity="template" id={tpl.id}>
                    <NavRow
                      label={planSummary(tpl.exercises)}
                      value={tpl.name}
                      onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: tpl.id } })}
                    />
                  </AgentRow>
                ))}
              </NavList>
            )}
          </View>
        </>
      )}
    </Screen>
  );
}
