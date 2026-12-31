import { useCallback, useEffect, useRef, useState } from 'react';
import { View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { Easing, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { withAlpha } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * How every bottom sheet in the app moves (ADR 0039): route drawers (ui/drawer/Drawer) and the
 * sheets DialogHost shows (set options, end workout, confirms, forms). One behaviour everywhere:
 * slides up from below on open, follows a drag on its grab bar (and the drawer's header), and slides
 * down to close: dragged past CLOSE_SHARE of its height, flicked faster than CLOSE_FLICK, a tap
 * outside, Android back, or `close()` from the content. A sheet that can't be dismissed (a question
 * that must be answered) keeps the look but ignores the drag and the tap outside.
 */
export const CLOSE_SHARE = 0.25;
/** Downward flick speed (px/s) that closes a sheet however far it was dragged. */
export const CLOSE_FLICK = 900;

export interface SheetMotion {
  /** px below the open position: 0 = open, the sheet's height = off screen. */
  off: SharedValue<number>;
  /** The sheet's height once laid out (before that, the window's: off screen either way). */
  height: SharedValue<number>;
  /** 0 = gone, 1 = open: for the scrim and anything that fades with the sheet. */
  shown: SharedValue<number>;
  /** Slide down, then run `after`. Repeated calls while closing do nothing. */
  close: (after?: () => void) => void;
  /** On its way out: the sheet takes no more touches (`pointerEvents`), so a second tap on Save doesn't save again. */
  gone: boolean;
  /** Put on the sheet's outer view when its height comes from its content. */
  onLayout: (e: LayoutChangeEvent) => void;
  /** Wrap the grab bar (and a header) in a GestureDetector with this. */
  drag: ReturnType<typeof usePanGesture>;
}

/**
 * `fixedHeight`: a sheet of a known height (a drawer) opens at once; without it the sheet opens
 * once its content has been laid out. `onClosed` runs when it has slid away.
 */
export function useSheetMotion({ fixedHeight, dismissable = true, onClosed }: { fixedHeight?: number; dismissable?: boolean; onClosed: () => void }): SheetMotion {
  const t = useTheme();
  const { height: screenH } = useWindowDimensions();
  const height = useSharedValue(fixedHeight ?? screenH);
  const off = useSharedValue(fixedHeight ?? screenH);
  const shown = useSharedValue(0);
  const closing = useRef(false);
  const [gone, setGone] = useState(false);
  /** Closing, for the drag: a sheet on its way out can't be caught. */
  const leaving = useSharedValue(false);
  const opened = useRef(false);
  const spring = t.motion.spring;

  const open = useCallback(() => {
    if (opened.current) return;
    opened.current = true;
    off.value = withSpring(0, { ...spring, overshootClamping: true });
    shown.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
  }, [off, shown, spring, t.motion.base]);

  useEffect(() => {
    if (fixedHeight === undefined) return;
    height.value = fixedHeight;
    open();
  }, [fixedHeight, height, open]);

  const close = useCallback(
    (after?: () => void) => {
      if (closing.current) return;
      closing.current = true;
      setGone(true);
      leaving.value = true;
      const done = () => {
        onClosed();
        after?.();
      };
      const ease = { duration: t.motion.base, easing: Easing.in(Easing.cubic) };
      shown.value = withTiming(0, ease);
      off.value = withTiming(height.value, ease, (fin) => {
        if (fin) scheduleOnRN(done);
      });
    },
    [height, leaving, off, onClosed, shown, t.motion.base],
  );

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      height.value = h;
      // Closed before it was ever laid out (Back at once): opening it now would stop the close half-way for good.
      if (!opened.current && !closing.current) {
        off.value = h;
        open();
      }
    },
    [height, off, open],
  );

  const drag = usePanGesture({
    enabled: dismissable,
    activeOffsetY: 8,
    onUpdate: (e) => {
      'worklet';
      if (leaving.value) return;
      off.value = Math.max(0, e.translationY);
      shown.value = 1 - off.value / height.value;
    },
    onDeactivate: (e) => {
      'worklet';
      if (leaving.value) return;
      if (off.value > height.value * CLOSE_SHARE || e.velocityY > CLOSE_FLICK) scheduleOnRN(close);
      else {
        off.value = withSpring(0, { ...spring, overshootClamping: true });
        shown.value = withTiming(1, { duration: t.motion.fast });
      }
    },
  });

  return { off, height, shown, close, gone, onLayout, drag };
}

/** The handle at the top of every sheet: where a drag to close starts. */
export function GrabBar() {
  const t = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', alignItems: 'center', paddingVertical: t.space.sm }}>
      <View style={{ width: 44, height: 4, borderRadius: 2, backgroundColor: withAlpha(t.colors.edge, t.effects.atRest) }} />
    </View>
  );
}
