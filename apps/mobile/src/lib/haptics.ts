import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { createHapticPace } from './hapticPace';

/**
 * The app's haptics, by meaning. Android uses the system's own feedback constants through
 * expo-haptics' `performAndroidHapticsAsync` (View.performHapticFeedback: the same clicks as the
 * system keyboard and clock picker, no VIBRATE permission, and silent when the phone's touch
 * feedback setting is off). Some constants are Android 11 or 14+ and the app supports Android 8+,
 * so on an older Android each kind plays the nearest constant that Android has (a platform branch,
 * not a fallback: it is the only working path there).
 * Fire and forget: nothing awaits the native call.
 * https://docs.expo.dev/versions/latest/sdk/haptics/
 */
export type HapticKind = 'key' | 'tick' | 'card' | 'dial' | 'slot' | 'go';

const A = Haptics.AndroidHaptics;
/** [preferred, its minimum Android API level, the constant every supported Android has]. */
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
  if (Platform.OS === 'android') {
    const [want, api, older] = ANDROID[kind];
    void Haptics.performAndroidHapticsAsync((Platform.Version as number) >= api ? want : older);
    return;
  }
  if (Platform.OS !== 'ios') return;
  void (
    kind === 'tick'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : kind === 'card'
        ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)
        : kind === 'go'
          ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
          : kind === 'key'
            ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            : Haptics.selectionAsync()
  );
};

/** Play a haptic. Dial and slot ticks are paced (35 ms) so a fast fling never buzzes. */
export const haptic = createHapticPace<HapticKind>({ play, minGapMs: { dial: 35, slot: 35 } });
