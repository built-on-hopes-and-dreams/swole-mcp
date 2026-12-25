import { router } from 'expo-router';
import { View } from 'react-native';
import { VoiceNote } from '../../../../features/workout/TimerSheets';
import { startersFor, timerLine, useTimers } from '../../../../features/workout/timers';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Kicker } from '../../../../ui/Text';

/** The user's timers that speak (ADR 0071): stopwatches and countdowns with the moments they say the time at. */
export default function Timers() {
  const t = useTheme();
  const timers = useTimers();
  const starters = startersFor(timers);
  return (
    <Screen footer={<PrimaryButton label="New timer" onPress={() => router.push('/workout/timer-edit')} />}>
      <PageHeader eyebrow="Training" title="Timers" about="Stopwatches and countdowns that say the time while you hold or carry. They play over your music and with the phone locked." />
      <View style={{ gap: t.space.xl }}>
        <VoiceNote />
        {timers.length ? (
          <NavList>
            {timers.map((x) => (
              <NavRow key={x.id} detail={timerLine(x)} title={x.name} onPress={() => router.push({ pathname: '/workout/timer-edit', params: { id: x.id } })} />
            ))}
          </NavList>
        ) : (
          <Body tone="muted">None yet. Make your own, or begin with a ready-made one.</Body>
        )}
        {starters.length ? (
          <View style={{ gap: t.space.sm }}>
            <Kicker>Ready-made</Kicker>
            <NavList>
              {starters.map((x) => (
                <NavRow key={x.name} detail={timerLine(x)} title={x.name} onPress={() => router.push({ pathname: '/workout/timer-edit', params: { starter: x.name } })} />
              ))}
            </NavList>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
