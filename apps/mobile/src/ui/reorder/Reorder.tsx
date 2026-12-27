import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeProvider';
import { setRowHeld } from '../heldRow';
import { keypad } from '../keypad/keypadState';
import { HoldRing } from '../HoldRing';
import { haptic } from '../../lib/haptics';
import { Backdrop } from '../backdrop/Backdrop';
import { glow } from '../energy';

const slotTick = () => haptic('slot');

/**
 * Hold-to-reorder for any vertical list whose items have arbitrary, changing content
 * (expanded cards, inputs, swipe rows). Holding a `ReorderHandle` still for `holdMs` shows a
 * countdown ring; then the list behind blurs, every item becomes a compact row, and the held one lifts
 * under the finger. Rows make room as it moves; letting go calls `onMove` once.
 *
 * Built on gesture-handler's pan with `activateAfterLongPress` (moving early fails the pan, so the
 * list keeps scrolling normally): https://docs.swmansion.com/react-native-gesture-handler/
 */

const ROW = 64;
const RING_DELAY_MS = 200; // a plain tap or scroll never flashes the ring

interface Shared {
  progress: SharedValue<number>;
  anchorY: SharedValue<number>;
  fingerY: SharedValue<number>;
  dragging: SharedValue<number>;
  holdMs: number;
  enabled: boolean;
  begin: (key: string, absY: number) => void;
  /** The finger left, at this height; null when the touch was taken away: then the row stays where it was. */
  drop: (absY: number | null) => void;
}
const ReorderContext = createContext<Shared | null>(null);

export function ReorderProvider({
  keys,
  renderRow,
  onMove,
  holdMs = 1000,
  action = 'reorder',
  children,
}: PropsWithChildren<{
  /** Item keys in current order. */
  keys: readonly string[];
  /** Compact row for an item while reordering (title + badge). */
  renderRow: (key: string, lifted: boolean) => ReactNode;
  onMove: (key: string, toIndex: number) => void;
  holdMs?: number;
  /** Ring text: "Hold 2 more seconds to {action}". */
  action?: string;
}>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);
  const anchorY = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const dragging = useSharedValue(0);
  const originY = useSharedValue(0);
  const listTop = useSharedValue(0);
  const target = useSharedValue(0);
  const lift = useSharedValue(0);
  const count = useSharedValue(0);
  const root = useRef<ComponentRef<typeof View>>(null);
  // The list, for the overlay's blur (expo-blur blurs a BlurTargetView that the BlurView sits outside of).
  const content = useRef<ComponentRef<typeof View>>(null);
  const box = useRef({ y: 0, h: 0 });
  const [drag, setDrag] = useState<{
    key: string;
    from: number;
    keys: string[];
    /** Where the first row stands, from the list's own top. */
    top: number;
  } | null>(null);
  // Set synchronously in begin(), so a drop that arrives before the overlay renders still lands.
  const dragRef = useRef<typeof drag>(null);
  const latest = useRef({ keys, onMove });
  latest.current = { keys, onMove };

  const measure = () =>
    root.current?.measureInWindow((_x, y, _w, h) => {
      box.current = { y, h };
      originY.value = y;
    });

  const begin = useCallback(
    (key: string, absY: number) => {
      keypad.close(); // the pad would cover the list being reordered
      const ks = [...latest.current.keys];
      const from = ks.indexOf(key);
      if (from < 0) return;
      const { y, h } = box.current;
      // Put the held row's slot under the finger, keeping the whole list on screen when it fits.
      const minTop = insets.top + t.space.md;
      const maxTop = h - insets.bottom - t.space.md - ks.length * ROW;
      const want = absY - y - from * ROW - ROW / 2;
      // Kept here too: read back from the UI thread at the drop, it may still be the last drag's.
      const top = maxTop >= minTop ? Math.min(maxTop, Math.max(minTop, want)) : minTop;
      listTop.value = top;
      target.value = from;
      count.value = ks.length;
      lift.value = withTiming(1, {
        duration: t.motion.base,
        easing: Easing.out(Easing.cubic),
      });
      dragRef.current = { key, from, keys: ks, top };
      setDrag(dragRef.current);
      setRowHeld(true);
    },
    [insets.bottom, insets.top, lift, listTop, t.motion.base, t.space.md, target],
  );

  // Left while a row was in the hand: nothing is any more.
  useEffect(() => () => void (dragRef.current && setRowHeld(false)), []);

  const finish = useCallback(() => setDrag(null), []);
  const drop = useCallback((absY: number | null) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setRowHeld(false);
    // Where the finger left counts: a busy phone may have told of few moves before it, or none.
    const to = absY === null ? d.from : Math.max(0, Math.min(d.keys.length - 1, Math.round((absY - box.current.y - ROW / 2 - d.top) / ROW)));
    target.value = to;
    // Settle the lifted row into its slot while the blur fades; the list underneath reorders now.
    fingerY.value = withSpring(box.current.y + d.top + to * ROW + ROW / 2, { ...t.motion.spring, overshootClamping: true });
    lift.value = withTiming(0, { duration: t.motion.base });
    // Close on a plain timer, never on an animation callback (an interrupted animation would skip it).
    setTimeout(finish, t.motion.base + 32);
    if (to !== d.from) latest.current.onMove(d.key, to);
  }, [finish, fingerY, lift, t.motion.base, t.motion.spring, target]);

  // Every card header reads this, so it changes only when what it holds does: a new object on each
  // render would re-render all the headers on every edit to the list, past their own memo.
  const enabled = keys.length > 1;
  const shared = useMemo<Shared>(
    () => ({ progress, anchorY, fingerY, dragging, holdMs, enabled, begin, drop }),
    [anchorY, begin, dragging, drop, enabled, fingerY, holdMs, progress],
  );

  // Target slot follows the finger.
  useAnimatedReaction(
    () => (count.value > 0 && dragging.value ? Math.round((fingerY.value - originY.value - ROW / 2 - listTop.value) / ROW) : -1),
    (slot) => {
      if (slot < 0) return;
      const next = Math.max(0, Math.min(count.value - 1, slot));
      // A detent each time the held card passes a slot, like a mouse wheel (paced in lib/haptics).
      if (next !== target.value) scheduleOnRN(slotTick);
      target.value = next;
    },
  );
  const ringStyle = useAnimatedStyle(() => {
    const y = anchorY.value - originY.value;
    return { top: y - 96 < insets.top ? y + 48 : y - 96 };
  });

  return (
    <ReorderContext value={shared}>
      <View ref={root} collapsable={false} onLayout={measure} style={{ flex: 1 }}>
        <BlurTargetView ref={content} style={{ flex: 1 }}>
          {children}
        </BlurTargetView>
        {drag ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Backdrop progress={lift} blurTarget={content} />
            {drag.keys.map((k, i) =>
              k === drag.key ? null : (
                <Slot key={k} index={i} from={drag.from} target={target} listTop={listTop} lift={lift}>
                  {renderRow(k, false)}
                </Slot>
              ),
            )}
            <Lifted fingerY={fingerY} originY={originY} lift={lift}>
              {renderRow(drag.key, true)}
            </Lifted>
          </View>
        ) : null}
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, alignItems: 'center' }, ringStyle]}>
          <HoldRing progress={progress} seconds={Math.round(holdMs / 1000)} action={action} />
        </Animated.View>
      </View>
    </ReorderContext>
  );
}

/** A non-held row: sits in its slot and slides to make room for the held one. */
function Slot({
  index: i,
  from,
  target,
  listTop,
  lift,
  children,
}: PropsWithChildren<{
  index: number;
  from: number;
  target: SharedValue<number>;
  listTop: SharedValue<number>;
  lift: SharedValue<number>;
}>) {
  const t = useTheme();
  const style = useAnimatedStyle(() => {
    const to = target.value;
    let slot = i;
    if (from < to && i > from && i <= to) slot = i - 1;
    else if (to < from && i >= to && i < from) slot = i + 1;
    return {
      opacity: lift.value,
      transform: [
        {
          translateY: withSpring(listTop.value + slot * ROW, {
            ...t.motion.spring,
            overshootClamping: true,
          }),
        },
      ],
    };
  });
  return <Animated.View style={[rowBase(t), { borderBottomWidth: 1, borderColor: t.colors.line }, style]}>{children}</Animated.View>;
}

/** The held row: follows the finger, raised. */
function Lifted({
  fingerY,
  originY,
  lift,
  children,
}: PropsWithChildren<{
  fingerY: SharedValue<number>;
  originY: SharedValue<number>;
  lift: SharedValue<number>;
}>) {
  const t = useTheme();
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, lift.value * 3),
    transform: [{ translateY: fingerY.value - originY.value - ROW / 2 }, { scale: 1 + 0.03 * lift.value }],
  }));
  return (
    <Animated.View
      style={[
        rowBase(t),
        {
          backgroundColor: t.colors.surface,
          borderWidth: t.effects.stroke,
          borderColor: t.colors.accent,
          ...glow(t, 'lg'),
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

const rowBase = (t: ReturnType<typeof useTheme>) =>
  ({
    position: 'absolute',
    top: 0,
    left: t.space.lg,
    right: t.space.lg,
    height: ROW,
    paddingHorizontal: t.space.sm,
    justifyContent: 'center',
    backgroundColor: t.colors.canvas,
    borderRadius: t.radius.sm,
  }) as const;

/** Wrap the part of an item that starts a reorder (e.g. a card header). Taps still pass through. */
export function ReorderHandle({ id, children }: PropsWithChildren<{ id: string }>) {
  const c = use(ReorderContext);
  if (!c) throw new Error('ReorderHandle must be inside ReorderProvider');
  const { progress, anchorY, fingerY, dragging, holdMs, enabled, begin, drop } = c;
  const pan = usePanGesture({
    enabled,
    activateAfterLongPress: holdMs,
    onBegin: (e) => {
      'worklet';
      anchorY.value = e.absoluteY;
      progress.value = 0;
      progress.value = withDelay(
        RING_DELAY_MS,
        withTiming(1, {
          duration: holdMs - RING_DELAY_MS,
          easing: Easing.linear,
        }),
      );
    },
    onActivate: (e) => {
      'worklet';
      cancelAnimation(progress);
      progress.value = 0;
      fingerY.value = e.absoluteY;
      dragging.value = 1;
      scheduleOnRN(begin, id, e.absoluteY);
    },
    onUpdate: (e) => {
      'worklet';
      if (dragging.value) fingerY.value = e.absoluteY;
    },
    onFinalize: (e) => {
      'worklet';
      cancelAnimation(progress);
      progress.value = 0;
      if (dragging.value) {
        dragging.value = 0;
        scheduleOnRN(drop, e.canceled ? null : e.absoluteY);
      }
    },
  });
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}
