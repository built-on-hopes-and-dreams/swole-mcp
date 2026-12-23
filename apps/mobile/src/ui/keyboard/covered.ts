/**
 * What the keyboard covers, for everything that must stay clear of it: the one place the app reads the
 * system keyboard (react-native-keyboard-controller, which follows Android's own insets frame by frame,
 * so a keyboard that closes any way ends what it covered) and the app's number pad (ui/keypad).
 *
 * Who uses what:
 * - fields: KeypadScrollView scrolls the focused one clear (Screen, Drawer, the workout screens);
 * - a screen's pinned footer and its lists: `useKeyboardLift`;
 * - sheets: they rise as far as there is room (`sheetRoom`), then their content scrolls.
 */
import { useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useKeypadHost } from '../keypad/Keypad';

export { fieldClearance, sheetRoom } from './clearance';

/** Height of the system keyboard over the window's bottom, less `hidden` (padding it may cover), as it moves. */
export function useKeyboardLift(hidden = 0): SharedValue<number> {
  const kb = useReanimatedKeyboardAnimation();
  return useDerivedValue(() => Math.max(0, -kb.height.value - hidden * kb.progress.value), [hidden]);
}

/** Height covered by whichever is up: the system keyboard or the app's number pad. */
export function useCovered(): SharedValue<number> {
  const kb = useReanimatedKeyboardAnimation();
  const host = useKeypadHost();
  const none = useSharedValue(0);
  const shown = host?.shown ?? none;
  const pad = host?.height ?? 0;
  return useDerivedValue(() => Math.max(0, -kb.height.value, shown.value * pad), [pad, shown]);
}
