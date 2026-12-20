import { router } from 'expo-router';
import { View } from 'react-native';
import { quiet } from '../../../../features/diet/actions';
import { atOnDay, useShownDay } from '../../../../features/diet/days';
import { useStacks } from '../../../../features/diet/StackPicker';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Daily stacks (D-11): items taken every day (the supplement stack, "morning chai ×2"), each logged
 * with one tap here, or by itself each day when the user chose it. Live: an agent's stack glows in.
 */
export default function Stacks() {
  const t = useTheme();
  const { engine } = useUserScope();
  const day = useShownDay();
  const { stacks, logged } = useStacks(engine, day);
  return (
    <Screen footer={<PrimaryButton label="New stack" onPress={() => router.push('/diet/stack')} />}>
      <PageHeader eyebrow="Food" title="Daily stacks" sub="What you take every day, in one tap." />
      <View style={{ gap: t.space.md }}>
        <AgentAdding root="daily_stacks" thing="a stack" />
        {stacks.length ? (
          stacks.map((s) => (
            <AgentRow key={s.id} root="daily_stacks" id={s.id} radius={t.radius.md}>
              <View style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.colors.line, backgroundColor: t.colors.surface }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Body weight="700" style={{ flex: 1 }}>
                    {s.name}
                  </Body>
                  <TextButton label="Edit" onPress={() => router.push({ pathname: '/diet/stack', params: { id: s.id } })} />
                </View>
                <Label>{`${s.items.length} ${s.items.length === 1 ? 'item' : 'items'}${s.localTime ? ` at ${s.localTime}` : ''}${s.autoLog ? ' · logs itself each day' : ''}`}</Label>
                <GhostButton
                  label={logged.has(s.id) ? 'Logged' : 'Log now'}
                  tone="accent"
                  solid={!logged.has(s.id)}
                  disabled={logged.has(s.id)}
                  onPress={() => void quiet(engine, 'log_stack', { stackId: s.id, at: atOnDay(day, engine.now()) })}
                />
              </View>
            </AgentRow>
          ))
        ) : (
          <Body tone="muted">No stacks yet. Make one for the supplements or drinks you have every day.</Body>
        )}
      </View>
    </Screen>
  );
}
