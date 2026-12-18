import { useEffect, useState, type ReactNode } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Animated expand/collapse on the UI thread with the theme's spring (stiff, no bounce). Only the
 * space *below* the header changes, so the header stays under the finger and everything after it
 * slides with the animation. The content mounts on first open and stays mounted (instant re-open).
 *
 * While it opens or closes, the content lays out at full height behind a clip whose height
 * springs. `resize` says what a change of height while open does:
 * - `spring`: the clip springs to the new height, so what is below slides (a set added to a card).
 * - `instant`: once fully open the content is back in the layout flow, clip gone, so what is around
 *   it moves in the same frame, never a beat later (a muscle group opened, ADR 0045).
 *
 * `height` (optional) receives the measured content height, so a parent can reserve scroll room
 * before a collapse.
 */
export function Collapsible({ open, resize, height, children }: { open: boolean; resize: 'spring' | 'instant'; height?: SharedValue<number>; children: ReactNode }) {
  const t = useTheme();
  const own = useSharedValue(0);
  const h = height ?? own;
  const progress = useSharedValue(open ? 1 : 0);
  // 1 once fully open and resizing instantly: the content is in the layout flow and the clip lets it be.
  const inFlow = useSharedValue(open && resize === 'instant' ? 1 : 0);
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
    else inFlow.value = 0;
    progress.value = withSpring(open ? 1 : 0, { ...t.motion.spring, overshootClamping: true }, (finished) => {
      'worklet';
      if (finished && open && resize === 'instant') inFlow.value = 1;
    });
  }, [open, resize, progress, inFlow, t.motion.spring]);

  const clip = useAnimatedStyle(() => ({ height: inFlow.value ? 'auto' : h.value * progress.value }));
  const content = useAnimatedStyle(() => ({ position: inFlow.value ? 'relative' : 'absolute' }));

  if (!mounted) return null;
  return (
    <Animated.View style={[{ overflow: 'hidden' }, clip]} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      <Animated.View
        style={[{ top: 0, left: 0, right: 0 }, content]}
        onLayout={(ev) => {
          const next = ev.nativeEvent.layout.height;
          // In flow, the clip isn't used: just keep the height for the next close. Otherwise the
          // first measure (or one while closed) jumps and a later one springs.
          h.value = inFlow.value || h.value === 0 || !open ? next : withSpring(next, { ...t.motion.spring, overshootClamping: true });
        }}
        pointerEvents={open ? 'auto' : 'none'}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}
