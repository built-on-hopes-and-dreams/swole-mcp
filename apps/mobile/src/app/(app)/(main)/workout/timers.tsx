import { router } from 'expo-router';
import { View } from 'react-native';
import { VoiceNote } from '../../../../features/workout/TimerSheets';
import { startersFor, timerLine, useTimers } from '../../../../features/workout/timers';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { Section } from '../../../../ui/Section';
import { Body } from '../../../../ui/Text';

/** The user's timers that speak (ADR 0071): stopwatches and countdowns with the moments they say the time at. */
export default function Timers() {
  const t = useTheme();
  const timers = useTimers();
  const starters = startersFor(timers);
  return (
    <Screen title="Timers" footer={<PrimaryButton label="New timer" onPress={() => router.push('/workout/timer-edit')} />}>
      <View style={{ gap: t.space.xl }}>
        <VoiceNote />
        {timers.length ? (
          <NavList>
            {timers.map((x) => (
              <NavRow key={x.id} detail={timerLine(x)} title={x.name} onPress={() => router.push({ pathname: '/workout/timer-edit', params: { id: x.id } })} />
            ))}
          </NavList>
        ) : (
          <Body tone="muted">No timers yet</Body>
        )}
        {starters.length ? (
          <Section title="Ready-made">
              {starters.map((x) => (
                <NavRow key={x.name} detail={timerLine(x)} title={x.name} onPress={() => router.push({ pathname: '/workout/timer-edit', params: { starter: x.name } })} />
              ))}
          </Section>
        ) : null}
      </View>
    </Screen>
  );
}
