import { useIsFocused, useNavigation, useRoute } from 'expo-router';
import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Backdrop } from '../backdrop/Backdrop';
import { glow } from '../energy';
import { sheetRoom, useCovered } from '../keyboard/covered';
import { KeypadScrollView } from '../keypad/KeypadScrollView';
import { OverlayInsetProvider, useOverlayInset } from '../overlayInset';
import { GrabBar, useSheetMotion } from '../sheet/sheetMotion';
import { useTheme } from '../../theme/ThemeProvider';
import { Display, Label } from '../Text';
import { settled } from './settled';

/**
 * Bottom drawer for a whole route (add/replace exercise, exercise info). The route is presented as
 * `transparentModal` with `animation: 'none'` (see DRAWER_SCREEN); this component does the motion,
 * the same as every sheet's (ui/sheet/sheetMotion): slides up on open, follows a drag on the grab
 * bar / header, slides down to close (drag, flick, scrim tap, Android back, or
 * `useDrawer().close()` from the content), then removes its own route, whatever is open over it by then:
 * a drawer that has slid away but keeps its route lies over the app unseen and takes every touch (ADR 0080).
 * Expo Router's modal presentations have no drag-to-dismiss on Android, hence our own.
 */
export const DRAWER_SCREEN = { presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } } as const;
/** Every route that is a drawer. */
export const DRAWERS = ['workout/add', 'exercise/[id]', 'diet/portion', 'diet/entry', 'diet/quick', 'body/weigh', 'body/fat', 'sleep/log', 'sleep/checkin', 'sleep/target', 'diet/step-target', 'diet/cups'] as const;

/** The lit line along its top. */
const EDGE = 3;

/** Whether this drawer can be seen: nothing over it, or only other drawers. */
function useInSight(): boolean {
  const navigation = useNavigation();
  const { key } = useRoute();
  return useSyncExternalStore(
    (changed) => navigation.addListener('state', changed),
    () => {
      const routes = navigation.getState()?.routes ?? [];
      return routes.slice(routes.findIndex((r) => r.key === key) + 1).every((r) => (DRAWERS as readonly string[]).includes(r.name));
    },
  );
}

/** Removes the route this is called in from its stack, and no other. */
function useRemoveRoute(): () => void {
  const navigation = useNavigation();
  const { key } = useRoute();
  return useCallback(() => {
    navigation.dispatch({ type: 'POP', payload: { count: 1 }, source: key, target: navigation.getState()?.key });
  }, [navigation, key]);
}

const Ctx = createContext<{ close: (after?: () => void) => void; rises: number; /** How tall its scrolled content is, told before the first frame. */ onContent: (height: number) => void } | null>(null);

/** Close the drawer this content is in (slides down, then pops the route, then runs `after`). */
export function useDrawer() {
  const c = use(Ctx);
  if (!c) throw new Error('useDrawer must be inside a Drawer');
  return c;
}

/**
 * `heightRatio`: the most of the screen it takes, one of the theme's `size.drawer` steps (default `xl`). One that holds less is as tall as what it holds.
 *
 * Its content scrolls, and either keyboard lifts the drawer as far as there is room, then scrolls the
 * focused field (and what follows it, a Save button) clear. `scroll={false}` for content that is a list
 * of its own; that list ends with KeyboardSpace. `scroll="pages"` for pages side by side (SwipePages),
 * each in a `DrawerScroll`, so each keeps its own place.
 */
export function Drawer({ over, title, header, children, heightRatio, scroll = true }: { /** The small line over the title: what it belongs to. */ over?: string; title?: string; /** In place of both, for one that holds more. */ header?: ReactNode; children: ReactNode; heightRatio?: number; scroll?: boolean | 'pages' }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const overlay = useOverlayInset();
  const { height: screenH } = useWindowDimensions();
  const most = Math.min(screenH * (heightRatio ?? t.size.drawer.xl), screenH - insets.top - t.space.md);
  const [content, setContent] = useState<number | null>(null);
  const [head, setHead] = useState(0);
  const top = useRef<ComponentRef<typeof View>>(null);
  const measureHead = useCallback(() => top.current?.measure((_x, _y, _w, height) => setHead((was) => settled(was, height))), []);
  useLayoutEffect(measureHead, [measureHead]);
  const h = scroll === true && content !== null && head ? Math.min(most, Math.ceil(head + content + EDGE)) : most;
  const m = useSheetMotion({ fixedHeight: h, onClosed: useRemoveRoute() });
  const { close } = m;

  // Back is for the page in front. Under a page opened from it, the drawer leaves Back alone.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close, focused]);

  const room = scroll ? sheetRoom(screenH, insets.top + t.space.md, h) : 0;
  const covered = useCovered();
  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: m.off.value - Math.min(room, covered.value) }] }), [room]);
  const inSight = useInSight();
  const onContent = useCallback((height: number) => setContent((was) => settled(was, height)), []);
  const ctx = useMemo(() => ({ close, rises: room, onContent }), [close, room, onContent]);

  return (
    <Ctx value={ctx}>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Backdrop progress={m.shown} dim live={inSight} onPress={() => close()} />
        <Animated.View
          pointerEvents={m.gone ? 'none' : 'auto'}
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: h,
              backgroundColor: t.colors.canvas,
              borderTopWidth: EDGE,
              borderColor: t.colors.accent,
              borderTopLeftRadius: t.radius.lg,
              borderTopRightRadius: t.radius.lg,
              ...glow(t, 'lg'),
            },
            sheet,
          ]}
        >
          <GestureDetector gesture={m.drag}>
            <View ref={top} collapsable={false} onLayout={measureHead} style={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.md }}>
              <GrabBar />
              {title === undefined ? (
                header
              ) : (
                <View style={{ gap: t.space.xs }}>
                  {over === undefined ? null : <Label>{over || ' '}</Label>}
                  <Display size={t.type.title} numberOfLines={2}>{title || ' '}</Display>
                </View>
              )}
            </View>
          </GestureDetector>
          {scroll === true ? (
            <DrawerScroll>{children}</DrawerScroll>
          ) : (
            // A list of its own (ui/PageList) or its pages run on behind the system's bar, and end above it.
            <OverlayInsetProvider value={Math.max(overlay, insets.bottom)}>
              <View style={{ flex: 1 }}>{children}</View>
            </OverlayInsetProvider>
          )}
        </Animated.View>
      </View>
    </Ctx>
  );
}

/** A drawer's scrolling content: all of it, or one page of a `scroll="pages"` drawer. It runs behind the system's bar and ends above it. */
export function DrawerScroll({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // A running workout's bar lies over the drawer's foot.
  const foot = Math.max(useOverlayInset(), insets.bottom);
  const c = use(Ctx);
  if (!c) throw new Error('DrawerScroll must be inside a Drawer');
  const { onContent } = c;
  const all = useRef<ComponentRef<typeof View>>(null);
  const measure = useCallback(() => all.current?.measure((_x, _y, _w, height) => onContent(height)), [onContent]);
  useLayoutEffect(measure, [measure]);
  return (
    <KeypadScrollView rises={c.rises} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
      {/* The page's foot is part of what is measured, so the drawer ends where its content does. */}
      <View ref={all} collapsable={false} onLayout={measure} style={{ paddingBottom: foot + t.space.lg }}>
        {children}
      </View>
    </KeypadScrollView>
  );
}
