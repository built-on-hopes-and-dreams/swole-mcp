import { router } from 'expo-router';
import { View } from 'react-native';
import { VoiceNote, timerRows } from '../../../../features/workout/TimerSheets';
import { useTimers } from '../../../../features/workout/timers';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { NavList } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { Body } from '../../../../ui/Text';

/** The user's timers that speak (ADR 0071): stopwatches and countdowns with the moments they say the time at. */
export default function Timers() {
  const t = useTheme();
  const timers = useTimers();
  return (
    <Screen title="Timers" footer={<PrimaryButton glyph="plus" label="New timer" onPress={() => router.push('/workout/timer-edit')} />}>
      <View style={{ gap: t.space.xl }}>
        <VoiceNote />
        {timers.length ? (
          <NavList>{timerRows(timers, (x) => router.push({ pathname: '/workout/timer-edit', params: { id: x.id } }))}</NavList>
        ) : (
          <Body tone="muted">No timers yet</Body>
        )}
      </View>
    </Screen>
  );
}
