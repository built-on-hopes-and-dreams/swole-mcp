import { router } from 'expo-router';
import { createContext, use, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { glow } from '../energy';
import { GrabBar, useSheetMotion } from '../sheet/sheetMotion';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * Bottom drawer for a whole route (add/replace exercise, exercise info). The route is presented as
 * `transparentModal` with `animation: 'none'` (see DRAWER_SCREEN); this component does the motion,
 * the same as every sheet's (ui/sheet/sheetMotion): slides up on open, follows a drag on the grab
 * bar / header, slides down to close (drag, flick, scrim tap, Android back, or
 * `useDrawer().close()` from the content), then pops the route.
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

/** `heightRatio`: a share of the screen, one of the theme's `size.drawer` steps (default `xl`). */
export function Drawer({ header, children, heightRatio }: { header?: ReactNode; children: ReactNode; heightRatio?: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const h = Math.min(screenH * (heightRatio ?? t.size.drawer.xl), screenH - insets.top - t.space.md);
  const popRoute = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, []);
  const m = useSheetMotion({ fixedHeight: h, onClosed: popRoute });
  const { close } = m;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: m.off.value }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: m.shown.value }));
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
          <GestureDetector gesture={m.drag}>
            <View style={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.sm }}>
              <GrabBar />
              {header}
            </View>
          </GestureDetector>
          <View style={{ flex: 1 }}>{children}</View>
        </Animated.View>
      </View>
    </Ctx>
  );
}
