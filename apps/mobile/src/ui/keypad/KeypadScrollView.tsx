import { createContext, use, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewProps, type KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import { useTheme } from '../../theme/ThemeProvider';
import { fieldClearance } from '../keyboard/covered';
import { PageMovesContext, createPageMoves } from '../inView';
import { useKeypadHost } from './Keypad';

type Target = ComponentRef<typeof View> | null;
export interface Reveal {
  /** Scroll the field fully into view: below the top of the list, above the pad. */
  show: (field: Target) => void;
  /** Same, but only if the list scrolled since the last `show` (cheap: call on every key). */
  follow: (field: Target) => void;
  /** Bring a block (a card) into view, its top first: as much as fits, never pushing its top out. */
  showBlock: (block: Target) => void;
}
const RevealContext = createContext<Reveal | null>(null);
/** For keypad fields: keep me in view above the pad (null outside a KeypadScrollView). */
export const useRevealAbovePad = () => use(RevealContext);

/**
 * ScrollView for screens with keypad fields and system-keyboard fields (notes) mixed.
 *
 * - App keypad: while it is open, the pad's height is added at the end, so the last field can
 *   scroll above it. The spacer appears in the same render as the activation (so the scroll that
 *   follows is never clamped) and shrinks with the pad's slide on close (so nothing jumps).
 *   The active field is scrolled into view, up or down, when it becomes active (tap, next,
 *   previous) and, if the user scrolled it away, on the next key.
 * - System keyboard: react-native-keyboard-controller's KeyboardAwareScrollView keeps the focused
 *   input (and its caret, as a note grows) above the keyboard, frame by frame
 *   (https://kirillzyusko.github.io/react-native-keyboard-controller/docs/api/components/keyboard-aware-scroll-view).
 * - It tells what is in it that it moved (ui/inView), so something heavy can stop while it is off the screen.
 * - `rises`: inside a sheet that moves up for either keyboard, by how much at most (ui/drawer/Drawer).
 * - `covered`: how much of its top a floating header lies over (ui/FloatingHeader).
 */
export function KeypadScrollView({ children, onScroll, onContentSizeChange, rises = 0, covered = 0, ...props }: KeyboardAwareScrollViewProps & { children?: ReactNode; rises?: number; covered?: number }) {
  const t = useTheme();
  const host = useKeypadHost();
  const win = useWindowDimensions();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const ref = useRef<KeyboardAwareScrollViewRef>(null);
  const y = useRef(0);
  const [moves] = useState(createPageMoves);
  const shownAt = useRef<number | null>(null);
  const padH = host?.height ?? 0;
  const open = host?.open ?? false;
  const margin = t.space.lg;
  const none = useSharedValue(0);
  const shown = host?.shown ?? none;
  // Full height the moment the pad opens (so the reveal below is never clamped); shrinks with the
  // pad's slide when it closes, so the list follows the pad down instead of jumping.
  const spacer = useAnimatedStyle(() => ({ height: open ? padH : padH * shown.value }), [open, padH]);

  const reveal = useMemo<Reveal>(() => {
    const show = (field: Target, block = false) => {
      shownAt.current = y.current;
      // Two frames: the pad spacer is laid out first. In a sheet, once it has risen with the pad.
      const laidOut = (fn: () => void) => (rises > 0 ? setTimeout(fn, t.motion.base + 34) : requestAnimationFrame(() => requestAnimationFrame(fn)));
      laidOut(() =>
        frame.current?.measureInWindow((_lx, listTop, _lw, listH) =>
          field?.measureInWindow((_x, fy, _w, fh) => {
            const top = listTop + covered + margin;
            const bottom = Math.min(listTop + listH, win.height - padH) - margin;
            let by = 0;
            if (fy < top) by = fy - top;
            // A block taller than the view stops with its top at the top.
            else if (fy + fh > bottom) by = block ? Math.min(fy + fh - bottom, fy - top) : fy + fh - bottom;
            if (by === 0) return;
            const to = Math.max(0, y.current + by);
            shownAt.current = to;
            ref.current?.scrollTo({ y: to, animated: true });
          }),
        ),
      );
    };
    return {
      show: (field) => show(field),
      showBlock: (block) => show(block, true),
      follow: (field) => {
        if (shownAt.current !== y.current) show(field);
      },
    };
  }, [covered, margin, padH, rises, t.motion.base, win.height]);

  return (
    <PageMovesContext value={moves}>
      <RevealContext value={reveal}>
        <View ref={frame} collapsable={false} style={{ flex: 1 }}>
          <KeyboardAwareScrollView
            ref={ref}
            bottomOffset={fieldClearance({ air: t.space.lg, rises })}
            // The app keypad closes the system keyboard; scrolling back then would undo its own reveal.
            disableScrollOnKeyboardHide
            scrollEventThrottle={16}
            {...props}
            onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
              y.current = e.nativeEvent.contentOffset.y;
              moves.moved();
              onScroll?.(e);
            }}
            onContentSizeChange={(w: number, h: number) => {
              moves.moved();
              onContentSizeChange?.(w, h);
            }}
          >
            {children}
            <Animated.View style={spacer} />
          </KeyboardAwareScrollView>
        </View>
      </RevealContext>
    </PageMovesContext>
  );
}
