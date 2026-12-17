import { createContext, use, useEffect, type ReactNode } from 'react';
import type { ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import { keypad } from '../keypad/keypadState';
import { textSpotlight } from './textSpotlight';

/**
 * "Spotlight" while typing: everything wrapped in <Dimmed> darkens (fades toward the dark canvas)
 * except what belongs to the focused field's group, so the field being edited stands out. Keypad
 * fields light their set row; system-keyboard fields (notes, workout name) light themselves
 * (`useTextSpotlight`). Overlays use `ui/backdrop/Backdrop` instead (darken, or blur for reordering).
 *
 * Derived, never driven (ADR 0015, 0016): the lit group is `keypad.pad().group`, which follows
 * native focus. Cells don't switch the spotlight on and off themselves, so the order in which
 * cells react to a focus change can't leave it off. The group lives in a shared
 * value: focus changes never re-render the list; only opacity animates (UI thread), and each
 * change restarts the fade toward its target, so it can't stop half-way.
 */
const Ctx = createContext<SharedValue<string> | null>(null);

export function FocusDimProvider({ children }: { children: ReactNode }) {
  const current = () => keypad.pad().group ?? textSpotlight.group() ?? '';
  const lit = useSharedValue(current());
  useEffect(() => {
    const sync = () => {
      lit.value = current();
    };
    sync();
    const offPad = keypad.subscribePad(sync);
    const offText = textSpotlight.subscribe(sync);
    return () => {
      offPad();
      offText();
    };
  }, [lit]);
  return <Ctx value={lit}>{children}</Ctx>;
}

/** Fades back while a field of another group is active. `owner` = the group that keeps this fully lit. */
export function Dimmed({ owner, style, children }: { owner?: string; style?: ViewStyle; children: ReactNode }) {
  const c = use(Ctx);
  const t = useTheme();
  const fallback = useSharedValue('');
  const key = c ?? fallback;
  const dim = useAnimatedStyle(() => {
    const lit = key.value === '' || (owner !== undefined && key.value === owner);
    return { opacity: withTiming(lit ? 1 : t.effects.focusDim, { duration: t.motion.base }) };
  });
  return <Animated.View style={[style, dim]}>{children}</Animated.View>;
}
