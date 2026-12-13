import { createContext, use, useMemo, type ReactNode } from 'react';
import type { ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * "Spotlight" while typing: when an input inside a <Dimmed owner=…> gets focus, everything else
 * wrapped in <Dimmed> fades back so the row being edited stands out. The focused key lives in a
 * shared value, so focus changes never re-render the list; only opacity animates (UI thread).
 * Outside a provider everything is a no-op.
 */
type FocusDim = { key: SharedValue<string>; focus: (k: string) => void; blur: (k: string) => void };
const Ctx = createContext<FocusDim | null>(null);

export function FocusDimProvider({ children }: { children: ReactNode }) {
  const key = useSharedValue('');
  const value = useMemo<FocusDim>(
    () => ({
      key,
      focus: (k) => {
        key.value = k;
      },
      blur: (k) => {
        if (key.value === k) key.value = '';
      },
    }),
    [key],
  );
  return <Ctx value={value}>{children}</Ctx>;
}

/** Focus/blur handlers for an input that belongs to `owner` (e.g. a set id). */
export function useFocusDim(owner: string | undefined) {
  const c = use(Ctx);
  return useMemo(
    () => (c && owner ? { onFocus: () => c.focus(owner), onBlur: () => c.blur(owner) } : { onFocus: undefined, onBlur: undefined }),
    [c, owner],
  );
}

/** Fades back while something else is focused. `owner` = the key that keeps this fully lit. */
export function Dimmed({ owner, style, children }: { owner?: string; style?: ViewStyle; children: ReactNode }) {
  const c = use(Ctx);
  const t = useTheme();
  const fallback = useSharedValue('');
  const key = c?.key ?? fallback;
  const dim = useAnimatedStyle(() => {
    const lit = key.value === '' || (owner !== undefined && key.value === owner);
    return { opacity: withTiming(lit ? 1 : 0.28, { duration: t.motion.base }) };
  });
  return <Animated.View style={[style, dim]}>{children}</Animated.View>;
}
