import { useCallback, useEffect, useRef, type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, cancelAnimation, interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { setRowHeld } from './heldRow';

const OPEN_W = 88;
/** Hold this long before the row comes loose. Shorter than reorder's hold: it only lifts one row. */
const HOLD_MS = 300;
/** The hold feedback starts late, so a tap or a scroll never flashes it. */
const FEEDBACK_DELAY_MS = 120;
const SPRING = { damping: 22, stiffness: 260 };

/**
 * Hold a row, then swipe it left to delete it. Moving before the hold ends fails the gesture, so
 * a scroll that starts anywhere on the row (inputs included) is just a scroll. Holding lifts the
 * row; dragging it left uncovers a red underlay whose bin grows in past the threshold. Letting go
 * past it asks `confirm`; "no" springs the row back. Screen readers get a "Delete" action.
 *
 * Built on gesture-handler's pan with `activateAfterLongPress`, the same pattern as ui/reorder
 * (https://docs.swmansion.com/react-native-gesture-handler/docs/gestures/use-pan-gesture).
 * Replaces ReanimatedSwipeable, whose pan activates on any horizontal move and has no hold option.
 */
export function SwipeToDelete({
  confirm,
  onDelete,
  enabled = true,
  radius,
  children,
}: PropsWithChildren<{ confirm: () => Promise<boolean>; onDelete: () => void; enabled?: boolean; /** The row's own corners: the delete button under it has the same, and a row on its way out is cut to them. */ radius: number }>) {
  const t = useTheme();
  const x = useSharedValue(0);
  const hold = useSharedValue(0); // 0 → 1 while holding still
  const lifted = useSharedValue(0);

  const ask = useCallback(async () => {
    if (await confirm()) onDelete();
    else x.value = withSpring(0, SPRING);
  }, [confirm, onDelete, x]);

  // Taken off the page while it is held: nothing is in the hand any more.
  const mine = useRef(false);
  const setHeld = useCallback((on: boolean) => {
    if (on === mine.current) return;
    mine.current = on;
    setRowHeld(on);
  }, []);
  useEffect(() => () => void (mine.current && setRowHeld(false)), []);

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
      hold.value = 0;
      lifted.value = withTiming(1, { duration: 120 });
      scheduleOnRN(setHeld, true);
    },
    onUpdate: (e) => {
      'worklet';
      if (!lifted.value) return;
      // Left only; a pull to the right gives a little and resists.
      x.value = e.translationX < 0 ? e.translationX : e.translationX * 0.15;
    },
    onFinalize: () => {
      'worklet';
      cancelAnimation(hold);
      hold.value = withTiming(0, { duration: 120 });
      scheduleOnRN(setHeld, false);
      if (!lifted.value) return;
      lifted.value = withTiming(0, { duration: 160 });
      if (x.value < -OPEN_W * 0.6) {
        x.value = withSpring(-OPEN_W, SPRING);
        scheduleOnRN(ask);
      } else {
        x.value = withSpring(0, SPRING);
      }
    },
  });

  // Held or swiped, the row is the card panel's own fill, so it covers the delete underlay. Lifted, it
  // also takes the accent tint behind its content, which sets it off from the panel and leaves its
  // raised input cells standing out (ADR 0045).
  const panelFill = t.colors.surface;
  const row = useAnimatedStyle(() => {
    const up = Math.max(hold.value, lifted.value);
    return {
      transform: [{ translateX: x.value }, { scale: 1 - 0.015 * hold.value - 0.02 * lifted.value }],
      backgroundColor: up > 0 || x.value !== 0 ? panelFill : 'transparent',
    };
  });
  const liftTint = useAnimatedStyle(() => ({ opacity: lifted.value }));
  const bin = useAnimatedStyle(() => {
    const p = -x.value / OPEN_W;
    return {
      opacity: interpolate(p, [0.2, 0.7], [0, 1], 'clamp'),
      transform: [{ scale: interpolate(p, [0.2, 1, 1.4], [0.6, 1, 1.15], 'clamp') }],
    };
  });
  const underlay = useAnimatedStyle(() => ({ opacity: x.value < 0 ? 1 : 0 }));
  // Cut to the row's own place, and so its rounded ends, only while it is out of it: at rest its shadow and marks may stand out.
  const place = useAnimatedStyle(() => ({ overflow: x.value !== 0 ? 'hidden' : 'visible' }));

  return (
    <Animated.View
      style={[{ borderRadius: radius }, place]}
      accessibilityActions={enabled ? [{ name: 'delete', label: 'Delete' }] : undefined}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'delete') void ask();
      }}
    >
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.danger, borderRadius: radius, overflow: 'hidden', alignItems: 'flex-end', justifyContent: 'center' }, underlay]}
      >
        <Animated.View style={[{ width: OPEN_W, alignItems: 'center' }, bin]}>
          <Glyph name="trash" size={22} color={t.colors.canvas} />
        </Animated.View>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ borderRadius: radius }, row]}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.accentSoft, borderRadius: radius }, liftTint]} />
          {children}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}
