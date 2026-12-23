import { FIXED_TEXT_MAX } from '../cellSize';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, type ComponentRef, type PropsWithChildren } from 'react';
import { BackHandler, Pressable, StyleSheet, View, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { haptic } from '../../lib/haptics';
import { glow } from '../energy';
import { Body, Kicker } from '../Text';
import { useFloat, useFloatSize } from '../float/FloatHost';
import { SetMark } from '../SetMark';

export interface HoldMenuItem<V extends string = string> {
  value: V;
  label: string;
  /** Short mark in the item's box (a letter, a number). */
  mark: string;
  /** The item's colour: its mark, its box, its light when the finger is on it. */
  color: string;
  /** Muted line beside the label. */
  detail?: string;
}

/** Hold this long before the menu opens: shorter than the row's hold-to-swipe, so this one wins. */
const HOLD_MS = 250;
/** The hold feedback starts late, so a tap never flashes it. */
const FEEDBACK_DELAY_MS = 90;
/** One row of the menu: a finger-sized target. */
const ROW = 48;
const MENU_W = 216;
/** How far outside the menu's sides the finger still counts as on it. */
const SLOP = 32;

/** Where the open menu is, in window coordinates, so the gesture can tell which row is under the finger. */
interface Geometry {
  left: number;
  right: number;
  /** Top of the first row. */
  top: number;
  count: number;
}
const NONE: Geometry = { left: 0, right: 0, top: 0, count: 0 };

/**
 * Hold-and-drag menu (ADR 0039), one shared control for choosing from a short list without a
 * sheet. Hold the trigger: it sinks, then a menu springs open beside it, with the current choice
 * level with the finger. Slide onto a row (each row lights in its colour and clicks under the
 * finger) and let go to choose it. Let go anywhere else and the menu stays open to tap, or tap
 * outside to close. A tap on the trigger does what the trigger does on its own (its child's
 * `onPress`). Screen readers get one action per item (`holdMenuActions`).
 */
export function HoldMenuTrigger<V extends string>({
  items,
  value,
  title,
  onSelect,
  enabled = true,
  children,
}: PropsWithChildren<{ items: readonly HoldMenuItem<V>[]; value: V; title: string; onSelect: (value: V) => void; enabled?: boolean }>) {
  const t = useTheme();
  const float = useFloat();
  const id = useId();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const geometry = useSharedValue<Geometry>(NONE);
  const hovered = useSharedValue(-1);
  const hold = useSharedValue(0);
  const open = useSharedValue(0);
  const opened = useSharedValue(false);

  // Latest props for the callbacks the gesture schedules (they outlive the render that made them).
  const latest = useRef({ items, value, onSelect, title });
  latest.current = { items, value, onSelect, title };

  const close = useCallback(() => {
    opened.value = false;
    hovered.value = -1;
    geometry.value = NONE;
    open.value = withTiming(0, { duration: t.motion.fast }, (done) => {
      if (done) scheduleOnRN(float.set, id, null);
    });
  }, [float, geometry, hovered, id, open, opened, t.motion.fast]);

  const choose = useCallback(
    (i: number) => {
      const item = latest.current.items[i];
      if (!item) return;
      haptic('tick');
      if (item.value !== latest.current.value) latest.current.onSelect(item.value);
      close();
    },
    [close],
  );

  const show = useCallback(() => {
    anchor.current?.measureInWindow((x, y, width, height) => {
      haptic('card');
      const { items: list, value: current, title: heading } = latest.current;
      float.set(
        id,
        <Menu
          title={heading}
          items={list}
          current={current}
          anchor={{ x, y, width, height }}
          geometry={geometry}
          hovered={hovered}
          open={open}
          onChoose={choose}
          onClose={close}
        />,
      );
    });
  }, [choose, close, float, geometry, hovered, id, open]);

  // The finger let go: on a row chooses it; anywhere else leaves the menu open to tap.
  const release = useCallback((i: number) => (i >= 0 ? choose(i) : undefined), [choose]);

  useEffect(() => () => float.set(id, null), [float, id]);

  const pan = usePanGesture({
    enabled,
    activateAfterLongPress: HOLD_MS,
    onBegin: () => {
      'worklet';
      hold.value = 0;
      hold.value = withDelay(FEEDBACK_DELAY_MS, withTiming(1, { duration: HOLD_MS - FEEDBACK_DELAY_MS, easing: Easing.linear }));
    },
    onActivate: () => {
      'worklet';
      cancelAnimation(hold);
      hold.value = withSpring(0, t.motion.pop);
      opened.value = true;
      hovered.value = -1;
      open.value = withSpring(1, t.motion.pop);
      scheduleOnRN(show);
    },
    onUpdate: (e) => {
      'worklet';
      const g = geometry.value;
      if (!opened.value || g.count === 0) return;
      const inside = e.absoluteX >= g.left - SLOP && e.absoluteX <= g.right + SLOP;
      const row = Math.floor((e.absoluteY - g.top) / ROW);
      const next = inside && row >= 0 && row < g.count ? row : -1;
      if (next !== hovered.value) {
        hovered.value = next;
        if (next >= 0) scheduleOnRN(haptic, 'slot');
      }
    },
    onFinalize: () => {
      'worklet';
      cancelAnimation(hold);
      if (hold.value > 0) hold.value = withTiming(0, { duration: t.motion.fast });
      if (opened.value) scheduleOnRN(release, hovered.value);
    },
  });

  const press = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.08 * hold.value }] }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View ref={anchor} collapsable={false} style={press}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

/** Screen-reader actions for a hold menu's items: spread on the trigger's accessible element. */
export function holdMenuActions<V extends string>(
  items: readonly HoldMenuItem<V>[],
  onSelect: (value: V) => void,
): { accessibilityActions: AccessibilityActionInfo[]; onAccessibilityAction: (e: AccessibilityActionEvent) => void } {
  return {
    accessibilityActions: items.map((i) => ({ name: `choose:${i.value}`, label: i.label })),
    onAccessibilityAction: (e) => {
      const item = items.find((i) => `choose:${i.value}` === e.nativeEvent.actionName);
      if (item) onSelect(item.value);
    },
  };
}

function Menu<V extends string>({
  title,
  items,
  current,
  anchor,
  geometry,
  hovered,
  open,
  onChoose,
  onClose,
}: {
  title: string;
  items: readonly HoldMenuItem<V>[];
  current: V;
  anchor: { x: number; y: number; width: number; height: number };
  geometry: SharedValue<Geometry>;
  hovered: SharedValue<number>;
  open: SharedValue<number>;
  onChoose: (i: number) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const layer = useFloatSize();
  const insets = useSafeAreaInsets();
  const head = t.space.xl;
  const height = head + items.length * ROW;
  const currentIndex = Math.max(0, items.findIndex((i) => i.value === current));
  // Beside the trigger, on its right unless that runs off the screen; the current row level with it.
  const rightSide = anchor.x + anchor.width + t.space.sm + MENU_W <= layer.width - t.space.sm;
  const left = rightSide ? anchor.x + anchor.width + t.space.sm : Math.max(t.space.sm, anchor.x - t.space.sm - MENU_W);
  const wantTop = anchor.y + anchor.height / 2 - head - currentIndex * ROW - ROW / 2;
  const top = Math.max(insets.top + t.space.sm, Math.min(wantTop, layer.height - insets.bottom - t.space.sm - height));

  useLayoutEffect(() => {
    geometry.value = { left, right: left + MENU_W, top: top + head, count: items.length };
  }, [geometry, head, items.length, left, top]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const scrim = useAnimatedStyle(() => ({ opacity: open.value }));
  const panel = useAnimatedStyle(() => ({ opacity: Math.min(1, open.value * 1.5), transform: [{ scale: 0.85 + 0.15 * open.value }] }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }, scrim]}>
        <Pressable style={StyleSheet.absoluteFill} onPressIn={onClose} accessibilityLabel="Close menu" accessibilityRole="button" />
      </Animated.View>
      <Animated.View
        style={[
          {
            position: 'absolute',
            left,
            top,
            width: MENU_W,
            height,
            transformOrigin: `${rightSide ? 0 : MENU_W}px ${anchor.y + anchor.height / 2 - top}px`,
            backgroundColor: t.colors.surface,
            borderRadius: t.radius.md,
            borderWidth: t.effects.stroke,
            borderColor: t.colors.edge,
            overflow: 'hidden',
            ...glow(t, 'md'),
          },
          panel,
        ]}
      >
        <View style={{ height: head, justifyContent: 'center', paddingHorizontal: t.space.md }}>
          <Kicker tone="muted" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{title}</Kicker>
        </View>
        {items.map((item, i) => (
          <Row key={item.value} item={item} index={i} hovered={hovered} current={item.value === current} onPress={() => onChoose(i)} />
        ))}
      </Animated.View>
    </View>
  );
}

function Row<V extends string>({ item, index, hovered, current, onPress }: { item: HoldMenuItem<V>; index: number; hovered: SharedValue<number>; current: boolean; onPress: () => void }) {
  const t = useTheme();
  // Worked out here: withAlpha isn't a worklet.
  const litColor = withAlpha(item.color, t.effects.typeBox.pressed);
  const lit = useAnimatedStyle(() => {
    const on = hovered.value === index;
    return {
      backgroundColor: withTiming(on ? litColor : 'transparent', { duration: t.motion.fast }),
      transform: [{ scale: withSpring(on ? 1.04 : 1, t.motion.pop) }],
    };
  });
  const bar = useAnimatedStyle(() => ({ opacity: withTiming(hovered.value === index || current ? 1 : 0, { duration: t.motion.fast }) }));
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: current }} accessibilityLabel={item.label}>
      <Animated.View style={[{ height: ROW, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingRight: t.space.md }, lit]}>
        <Animated.View style={[{ width: 3, alignSelf: 'stretch', backgroundColor: item.color }, bar]} />
        <SetMark mark={item.mark} color={item.color} />
        <Body weight={current ? '700' : '400'} style={{ flex: 1 }} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>
          {item.label}
        </Body>
        {current ? <Glyph name="check" size={16} color={item.color} /> : null}
      </Animated.View>
    </Pressable>
  );
}
