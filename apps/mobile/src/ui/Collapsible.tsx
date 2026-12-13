import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Animated expand/collapse on the UI thread with the theme's spring (stiff, no bounce). Only the
 * space *below* the header changes, so the header stays under the finger and everything after it
 * slides with the animation. The content mounts on first open and stays mounted (instant re-open).
 *
 * `height` (optional) receives the measured content height, so a parent can reserve scroll room
 * before a collapse.
 */
export function Collapsible({ open, height, children }: { open: boolean; height?: SharedValue<number>; children: ReactNode }) {
  const t = useTheme();
  const own = useSharedValue(0);
  const h = height ?? own;
  const progress = useSharedValue(open ? 1 : 0);
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
    progress.value = withSpring(open ? 1 : 0, { ...t.motion.spring, overshootClamping: true });
  }, [open, progress, t.motion.spring]);

  const style = useAnimatedStyle(() => ({ height: h.value * progress.value }));

  if (!mounted) return null;
  return (
    <Animated.View style={[{ overflow: 'hidden' }, style]} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      {/* Absolutely positioned so it lays out at full height while the clip animates. */}
      <View
        style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
        onLayout={(ev) => {
          const next = ev.nativeEvent.layout.height;
          // First measure (or while closed) jumps; later changes (a set added/removed) spring, so
          // everything below the card slides instead of jumping.
          h.value = h.value === 0 || !open ? next : withSpring(next, { ...t.motion.spring, overshootClamping: true });
        }}
        pointerEvents={open ? 'auto' : 'none'}
      >
        {children}
      </View>
    </Animated.View>
  );
}
