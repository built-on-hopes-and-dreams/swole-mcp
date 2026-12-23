import { useCallback } from 'react';
import { KeyboardController } from 'react-native-keyboard-controller';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeypadHost } from '../keypad/Keypad';
import { keypad } from '../keypad/keypadState';

/**
 * Ends typing, on either keyboard, and resolves once it is gone. What opens over a field (a list, the
 * wheels) waits for this before it measures the field: a screen or drawer lifted by a keyboard moves back
 * as the keyboard leaves, and a panel placed before that would hang where the field used to be.
 */
export function useKeyboardsGone(): () => Promise<void> {
  const t = useTheme();
  const host = useKeypadHost();
  return useCallback(async () => {
    if (host && host.shown.value > 0) {
      keypad.close();
      await new Promise((r) => setTimeout(r, t.motion.fast));
    }
    // The wait has an end: `dismiss` answers only once it hears the keyboard hide, and a keyboard that went
    // away unheard (the app was left meanwhile) must not keep a field from opening.
    if (KeyboardController.isVisible()) await Promise.race([KeyboardController.dismiss(), new Promise((r) => setTimeout(r, t.motion.slow))]);
  }, [host, t.motion.fast, t.motion.slow]);
}
