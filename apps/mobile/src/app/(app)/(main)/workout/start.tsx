import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useWorkoutActions, useRunningWorkout } from '../../../../features/workout/hooks';
import { planSummary } from '../../../../features/templates/format';
import { useTemplateChoices } from '../../../../features/templates/hooks';
import { starterSeed } from '../../../../features/templates/starters';
import { useOpenTemplateEditor } from '../../../../features/templates/useOpenEditor';
import { TextButton } from '../../../../ui/TextButton';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { AgentRow } from '../../../../features/live/AgentRow';
import { AgentAdding } from '../../../../features/live/AgentAdding';

/**
 * Pick how to train: blank, or from a template (summary first). With no templates yet, the starter
 * plans (the same ones the Library shows, templates/choices.ts) open in the editor as your own copy.
 * Routines will add "Today" on top.
 */
export default function StartWorkout() {
  const t = useTheme();
  const actions = useWorkoutActions();
  const active = useRunningWorkout();
  const choices = useTemplateChoices();
  const openEditor = useOpenTemplateEditor();

  const empty = () => {
    actions.start();
    router.replace('/workout/active');
  };

  return (
    <Screen>
      <PageHeader eyebrow="Start" title="Train" about="Pick a template or start empty and add as you go." />
      {active ? (
        <View style={{ gap: t.space.sm }}>
          <Body tone="accent">You have a workout running. Finish or cancel it to start another.</Body>
          <NavList>
            <NavRow detail="In progress" title={active.name} onPress={() => router.replace('/workout/active')} />
          </NavList>
        </View>
      ) : (
        <>
          <View>
            <NavList>
              <NavRow glyph="plus" title="Empty workout" onPress={empty} />
            </NavList>
          </View>
          <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Label>Templates</Label>
              <TextButton label={choices.saved ? 'Manage' : 'New template'} onPress={() => router.push('/library/templates')} />
            </View>
            <AgentAdding root="templates" thing="a template" />
            {choices.saved ? (
              <NavList>
                {choices.rows.map(({ template: tpl }) => (
                  <AgentRow key={tpl.id} root="templates" id={tpl.id}>
                    <NavRow
                      detail={planSummary(tpl.exercises)}
                      title={tpl.name}
                      onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: tpl.id } })}
                    />
                  </AgentRow>
                ))}
              </NavList>
            ) : (
              <>
                <Body tone="muted">No templates yet. Start from one of these, make your own in Library, or finish this workout and keep it as one.</Body>
                <NavList>
                  {choices.starters.map((s) => (
                    <NavRow key={s.key} detail={`${s.note} · ${planSummary(s.exercises)}`} title={s.name} onPress={() => void openEditor(null, starterSeed(s, Crypto.randomUUID))} />
                  ))}
                </NavList>
              </>
            )}
          </View>
        </>
      )}
    </Screen>
  );
}
