import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { createHapticPace } from './hapticPace';

/**
 * The app's haptics, by meaning. Android uses the system's own feedback constants through
 * expo-haptics' `performAndroidHapticsAsync` (View.performHapticFeedback: the same clicks as the
 * system keyboard and clock picker, no VIBRATE permission, and silent when the phone's touch
 * feedback setting is off). Some constants are Android 11 or 14+, so each kind has a fallback.
 * Fire and forget: nothing awaits the native call.
 * https://docs.expo.dev/versions/latest/sdk/haptics/
 */
export type HapticKind = 'key' | 'tick' | 'card' | 'dial' | 'slot' | 'go';

const A = Haptics.AndroidHaptics;
/** [preferred, its minimum Android API level, fallback available everywhere]. */
const ANDROID: Record<HapticKind, [Haptics.AndroidHaptics, number, Haptics.AndroidHaptics]> = {
  key: [A.Keyboard_Tap, 0, A.Keyboard_Tap],
  tick: [A.Confirm, 30, A.Virtual_Key],
  card: [A.Context_Click, 0, A.Context_Click],
  dial: [A.Clock_Tick, 0, A.Clock_Tick],
  slot: [A.Segment_Tick, 34, A.Clock_Tick],
  // A firm click for the screen's primary action and switching sections (ADR 0032).
  go: [A.Virtual_Key, 0, A.Virtual_Key],
};

const play = (kind: HapticKind) => {
  try {
    playNow(kind);
  } catch {
    // An app built before expo-haptics was added has no native module: no haptics, no crash.
  }
};

const playNow = (kind: HapticKind) => {
  if (Platform.OS === 'android') {
    const [want, api, fallback] = ANDROID[kind];
    Haptics.performAndroidHapticsAsync((Platform.Version as number) >= api ? want : fallback).catch(() => {});
    return;
  }
  if (Platform.OS !== 'ios') return;
  const run =
    kind === 'tick'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : kind === 'card'
        ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)
        : kind === 'go'
          ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
          : kind === 'key'
            ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            : Haptics.selectionAsync();
  run.catch(() => {});
};

/** Play a haptic. Dial and slot ticks are paced (35 ms) so a fast fling never buzzes. */
export const haptic = createHapticPace<HapticKind>({ play, minGapMs: { dial: 35, slot: 35 } });
