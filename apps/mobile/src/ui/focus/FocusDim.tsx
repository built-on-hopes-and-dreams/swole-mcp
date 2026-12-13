import { createContext, use, useEffect, type ReactNode } from 'react';
import type { ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import { keypad } from '../keypad/controller';

/**
 * "Spotlight" while typing on the app keypad: everything wrapped in <Dimmed> fades back except
 * what belongs to the active field's group (its set row), so the row being edited stands out.
 *
 * Derived, never driven (ADR 0015): the lit group is `keypad.pad().group`, read from the keypad
 * controller whenever it changes. Cells don't switch the spotlight on and off themselves, so the
 * order in which cells react to a focus change can't leave it off. The group lives in a shared
 * value: focus changes never re-render the list; only opacity animates (UI thread), and each
 * change restarts the fade toward its target, so it can't stop half-way.
 */
const Ctx = createContext<SharedValue<string> | null>(null);

export function FocusDimProvider({ children }: { children: ReactNode }) {
  const lit = useSharedValue(keypad.pad().group ?? '');
  useEffect(() => {
    const sync = () => {
      lit.value = keypad.pad().group ?? '';
    };
    sync();
    return keypad.subscribePad(sync);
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
    return { opacity: withTiming(lit ? 1 : 0.28, { duration: t.motion.base }) };
  });
  return <Animated.View style={[style, dim]}>{children}</Animated.View>;
}
