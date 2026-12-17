import { router } from 'expo-router';
import { createContext, use, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { glow } from '../energy';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * Bottom drawer for a whole route (add/replace exercise, exercise info). The route is presented as
 * `transparentModal` with `animation: 'none'` (see DRAWER_SCREEN); this component does the motion:
 * slides up on open, follows a drag on the grab bar / header, and slides down to close (drag past a
 * quarter, flick, scrim tap, Android back, or `useDrawer().close()` from the content).
 * Expo Router's modal presentations have no drag-to-dismiss on Android, hence our own.
 */
export const DRAWER_SCREEN = { presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } } as const;

const Ctx = createContext<{ close: (after?: () => void) => void } | null>(null);

/** Close the drawer this content is in (slides down, then pops the route, then runs `after`). */
export function useDrawer() {
  const c = use(Ctx);
  if (!c) throw new Error('useDrawer must be inside a Drawer');
  return c;
}

export function Drawer({ header, children, heightRatio = 0.86 }: { header?: ReactNode; children: ReactNode; heightRatio?: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const h = Math.min(screenH * heightRatio, screenH - insets.top - t.space.md);
  const y = useSharedValue(h); // 0 = open, h = off screen
  const closing = useRef(false);

  useEffect(() => {
    y.value = withSpring(0, { ...t.motion.spring, overshootClamping: true });
  }, [y, t.motion.spring]);

  const close = useCallback(
    (after?: () => void) => {
      if (closing.current) return;
      closing.current = true;
      const done = () => {
        if (router.canGoBack()) router.back();
        after?.();
      };
      y.value = withTiming(h, { duration: t.motion.base, easing: Easing.in(Easing.cubic) }, (fin) => {
        if (fin) scheduleOnRN(done);
      });
    },
    [h, y, t.motion.base],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const drag = usePanGesture({
    activeOffsetY: 8,
    onUpdate: (e) => {
      'worklet';
      y.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (y.value > h * 0.25 || e.velocityY > 900) scheduleOnRN(close);
      else y.value = withSpring(0, { ...t.motion.spring, overshootClamping: true });
    },
  });

  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: 1 - y.value / h }));
  const ctx = useMemo(() => ({ close }), [close]);

  return (
    <Ctx value={ctx}>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, scrim]}>
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]} onPress={() => close()} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: h,
              backgroundColor: t.colors.canvas,
              borderTopWidth: 3,
              borderColor: t.colors.accent,
              borderTopLeftRadius: t.radius.md,
              borderTopRightRadius: t.radius.md,
              ...glow(t, 'lg'),
              paddingBottom: insets.bottom,
            },
            sheet,
          ]}
        >
          <GestureDetector gesture={drag}>
            <View style={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.sm }}>
              <View style={{ alignSelf: 'center', width: 44, height: 4, borderRadius: 2, backgroundColor: t.colors.line, marginVertical: t.space.sm }} />
              {header}
            </View>
          </GestureDetector>
          <View style={{ flex: 1 }}>{children}</View>
        </Animated.View>
      </View>
    </Ctx>
  );
}
