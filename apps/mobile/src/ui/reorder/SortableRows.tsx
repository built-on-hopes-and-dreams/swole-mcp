import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { measure, scrollTo, useAnimatedRef, useAnimatedStyle, useFrameCallback, useScrollOffset, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { haptic } from '../../lib/haptics';
import { glow } from '../energy';

const ROW = 52;
/** This close to the list's top or bottom edge a held row scrolls it, faster the closer it gets. */
const EDGE = 64;
const SCROLL_SPEED = 9;
const slotTick = () => haptic('slot');

/** Where each row stands, by key. */
type Places = Record<string, number>;
const placesOf = (keys: readonly string[]): Places => Object.fromEntries(keys.map((k, i) => [k, i]));

/** `places` with one row moved to a slot and the ones between making room. */
function moved(places: Places, key: string, to: number): Places {
  'worklet';
  const from = places[key]!;
  const next: Places = {};
  for (const k in places) {
    const at = places[k]!;
    next[k] = k === key ? to : from < to && at > from && at <= to ? at - 1 : to < from && at >= to && at < from ? at + 1 : at;
  }
  return next;
}

/**
 * Short rows put in order by their grip (a superset's sets): press the grip and the row lifts at once,
 * follows the finger and the others make room; near an edge the list scrolls. Anywhere else on it, a drag
 * scrolls. Each row's place lives on the UI thread by its key, so letting go never flashes the old order.
 * For cards of any height held anywhere, see Reorder.tsx.
 */
export function SortableRows({
  rows,
  onOrder,
  maxHeight,
}: {
  /** In their order now; `label` names one for a screen reader. */
  rows: readonly { key: string; label: string; body: ReactNode }[];
  /** The keys in their new order, each time a row is let go somewhere else. */
  onOrder: (keys: string[]) => void;
  maxHeight: number;
}) {
  const list = useAnimatedRef<Animated.ScrollView>();
  const scroll = useScrollOffset(list);
  const places = useSharedValue<Places>(placesOf(rows.map((r) => r.key)));
  /** The held row, or none; its middle, in the list's own height; the finger on the screen. */
  const held = useSharedValue<string | null>(null);
  const middle = useSharedValue(0);
  const finger = useSharedValue(0);
  const count = rows.length;
  const height = Math.min(maxHeight, count * ROW);

  const order = rows.map((r) => r.key).join();
  useEffect(() => {
    places.value = placesOf(order.split(','));
  }, [order, places]);

  const follow = () => {
    'worklet';
    const key = held.value;
    const box = measure(list);
    if (key === null || !box) return;
    middle.value = Math.max(ROW / 2, Math.min(count * ROW - ROW / 2, finger.value - box.pageY + scroll.value));
    const to = Math.max(0, Math.min(count - 1, Math.floor(middle.value / ROW)));
    if (to === places.value[key]) return;
    places.value = moved(places.value, key, to);
    scheduleOnRN(slotTick);
  };
  useFrameCallback(() => {
    'worklet';
    if (held.value === null || count * ROW <= height) return;
    const box = measure(list);
    if (!box) return;
    const at = finger.value - box.pageY;
    const push = at < EDGE ? at / EDGE - 1 : at > height - EDGE ? 1 - (height - at) / EDGE : 0;
    if (push === 0) return;
    const next = Math.max(0, Math.min(count * ROW - height, scroll.value + Math.max(-1, Math.min(1, push)) * SCROLL_SPEED));
    if (next === scroll.value) return;
    scrollTo(list, 0, next, false);
    follow();
  });
  const drop = (at: Places) => {
    const next = Object.entries(at).sort((a, b) => a[1] - b[1]).map(([k]) => k);
    if (next.join() !== order) onOrder(next);
  };
  const shift = (key: string, by: number) => {
    const to = rows.findIndex((r) => r.key === key) + by;
    if (to >= 0 && to < count) drop(moved(placesOf(rows.map((r) => r.key)), key, to));
  };

  return (
    <Animated.ScrollView ref={list} nestedScrollEnabled showsVerticalScrollIndicator={count * ROW > height} style={{ height }} contentContainerStyle={{ height: count * ROW }}>
      {rows.map((r) => (
        <Row key={r.key} id={r.key} label={r.label} places={places} held={held} middle={middle} finger={finger} follow={follow} drop={drop} shift={shift}>
          {r.body}
        </Row>
      ))}
    </Animated.ScrollView>
  );
}

function Row({
  id,
  label,
  places,
  held,
  middle,
  finger,
  follow,
  drop,
  shift,
  children,
}: {
  id: string;
  label: string;
  places: SharedValue<Places>;
  held: SharedValue<string | null>;
  middle: SharedValue<number>;
  finger: SharedValue<number>;
  follow: () => void;
  drop: (at: Places) => void;
  shift: (key: string, by: number) => void;
  children: ReactNode;
}) {
  const t = useTheme();
  const pan = usePanGesture({
    // The grip is the only thing that moves a row, so an upright drag on it starts at once.
    activeOffsetY: [-2, 2],
    onActivate: (e) => {
      'worklet';
      finger.value = e.absoluteY;
      held.value = id;
      follow();
      scheduleOnRN(slotTick);
    },
    onUpdate: (e) => {
      'worklet';
      if (held.value !== id) return;
      finger.value = e.absoluteY;
      follow();
    },
    onFinalize: (e) => {
      'worklet';
      if (held.value !== id) return;
      // Where the finger left counts: a busy phone may have told of few moves before it, or none.
      if (!e.canceled) {
        finger.value = e.absoluteY;
        follow();
      }
      held.value = null;
      scheduleOnRN(drop, places.value);
    },
  });
  const place = useAnimatedStyle(() => {
    const mine = held.value === id;
    // The held row is under the finger; the others, and it once let go, glide to their places.
    const y = mine ? middle.value - ROW / 2 : withSpring((places.value[id] ?? 0) * ROW, { ...t.motion.spring, overshootClamping: true });
    return { transform: [{ translateY: y }], zIndex: mine ? 1 : 0 };
  });
  const lift = useAnimatedStyle(() => ({ opacity: withTiming(held.value === id ? 1 : 0, { duration: t.motion.fast }) }));
  return (
    <Animated.View
      accessible
      accessibilityLabel={label}
      accessibilityActions={[
        { name: 'up', label: 'Move up' },
        { name: 'down', label: 'Move down' },
      ]}
      onAccessibilityAction={(e) => shift(id, e.nativeEvent.actionName === 'up' ? -1 : 1)}
      style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: ROW, flexDirection: 'row', alignItems: 'center' }, place]}
    >
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', left: 0, right: 0, top: 2, bottom: 2, borderRadius: t.radius.sm, backgroundColor: t.colors.raised, borderWidth: t.effects.stroke, borderColor: t.colors.accent, ...glow(t, 'md') }, lift]}
      />
      <View style={{ flex: 1, paddingLeft: t.space.sm }}>{children}</View>
      <GestureDetector gesture={pan}>
        <View style={{ width: ROW, height: ROW, alignItems: 'center', justifyContent: 'center' }}>
          <Glyph name="grip" size={18} color={t.colors.inkMuted} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}
