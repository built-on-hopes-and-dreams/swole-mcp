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
import { Screen } from '../../../../ui/Screen';
import { Heading } from '../../../../ui/Section';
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
    <Screen title="Start a workout">
      {active ? (
        <View style={{ gap: t.space.sm }}>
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
            <Heading title={choices.saved ? 'Templates' : 'Starter templates'} end={<TextButton label={choices.saved ? 'See all' : 'New template'} onPress={() => router.push('/library/templates')} />} />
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
                <NavList>
                  {choices.starters.map((s) => (
                    <NavRow key={s.key} detail={`${s.note} · ${planSummary(s.exercises)}`} title={s.name} onPress={() => void openEditor(null, starterSeed(s, Crypto.randomUUID))} />
                  ))}
                </NavList>
            )}
          </View>
        </>
      )}
    </Screen>
  );
}
