import { router } from 'expo-router';
import { View } from 'react-native';
import { SET_TYPES, type SetTypeId } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { useStatBasis } from '../../../../features/exercises/catalog';
import { useTimers } from '../../../../features/workout/timers';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Kicker } from '../../../../ui/Text';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Profile > Training: which kinds of set count (ADR 0068), and the timers that speak (ADR 0071). A choice is
 * one command and shows at once; every total, chart and muscle picture is worked out again from it.
 */
export default function TrainingSettings() {
  const t = useTheme();
  const { engine } = useUserScope();
  const { counted } = useStatBasis();
  const timers = useTimers();
  const choose = (id: SetTypeId) => void quiet(engine, 'update_profile', { setCounts: { [id]: !counted.has(id) } });
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Training" sub="What counts in your numbers, and your timers." />
      <View style={{ gap: t.space.xl }}>
        <View style={{ gap: t.space.sm }}>
          <Kicker>Sets that count</Kicker>
          <NavList>
            {SET_TYPES.map((s) => (
              <ToggleRow key={s.id} label={s.label} detail={s.detail} checked={counted.has(s.id)} locked={s.choice ? undefined : 'Always counts'} onToggle={() => choose(s.id)} />
            ))}
          </NavList>
          <Body tone="muted">
            Volume, sets, reps, records, charts and muscles follow this, past workouts too. Medals you already earned stay as they are.
          </Body>
          <Body tone="muted">A left and a right set together are one set. Each works its own side of the body.</Body>
        </View>
        <View style={{ gap: t.space.sm }}>
          <Kicker>Timers</Kicker>
          <NavList>
            <NavRow label="Timers that speak" value={timers.length ? timers.map((x) => x.name).join(', ') : 'Make one'} onPress={() => router.push('/workout/timers')} />
          </NavList>
        </View>
      </View>
    </Screen>
  );
}
