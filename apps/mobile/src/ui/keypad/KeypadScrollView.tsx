import { createContext, use, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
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
  /** Go to a block, as a link into the page: its top at the top of the list, wherever it stands now. */
  goTo: (block: Target) => void;
}
const RevealContext = createContext<Reveal | null>(null);
/** The fields of a page that are wrong now, for `showProblems`. */
const ProblemContext = createContext<Set<{ current: Target }> | null>(null);
const pages = new Set<() => void>();
/**
 * Brings the topmost wrong field of the page into view: called when a Save is pressed that can't save, so what is
 * wrong is never off the screen (ADR 0081). Only then: a field that turns wrong while it is typed in moves nothing.
 */
export const showProblems = () => pages.forEach((show) => show());
/** Tells the page a field is wrong, so `showProblems` can go to it. Put the ref on the field's outer view. */
export function useProblemInView(error: string | null | undefined) {
  const problems = use(ProblemContext);
  const ref = useRef<ComponentRef<typeof View>>(null);
  const wrong = !!error;
  useEffect(() => {
    if (!wrong || !problems) return;
    problems.add(ref);
    return () => void problems.delete(ref);
  }, [wrong, problems]);
  return ref;
}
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
  const foot = typeof props.bottomOffset === 'number' ? props.bottomOffset : 0;
  const none = useSharedValue(0);
  const shown = host?.shown ?? none;
  // Full height the moment the pad opens (so the reveal below is never clamped); shrinks with the
  // pad's slide when it closes, so the list follows the pad down instead of jumping.
  const spacer = useAnimatedStyle(() => ({ height: open ? padH : padH * shown.value }), [open, padH]);

  const reveal = useMemo<Reveal>(() => {
    const show = (field: Target, block = false, toTop = false) => {
      shownAt.current = y.current;
      // Two frames: the pad spacer is laid out first. In a sheet, once it has risen with the pad.
      const laidOut = (fn: () => void) => (rises > 0 ? setTimeout(fn, t.motion.base + 34) : requestAnimationFrame(() => requestAnimationFrame(fn)));
      laidOut(() =>
        frame.current?.measureInWindow((_lx, listTop, _lw, listH) =>
          field?.measureInWindow((_x, fy, _w, fh) => {
            const top = listTop + covered + margin;
            // A floating footer lies over the list's end; a block must clear it to be seen.
            const bottom = Math.min(listTop + listH, win.height - padH) - (block ? Math.max(margin, foot) : margin);
            let by = 0;
            if (toTop || fy < top) by = fy - top;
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
      goTo: (block) => show(block, true, true),
      follow: (field) => {
        if (shownAt.current !== y.current) show(field);
      },
    };
  }, [covered, foot, margin, padH, rises, t.motion.base, win.height]);

  const showBlock = useRef(reveal.showBlock);
  showBlock.current = reveal.showBlock;
  const [problems] = useState(() => new Set<{ current: Target }>());
  const goToProblem = useRef(() => {
    // Once the fields have been told: they turn wrong in the render that follows the press.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const fields = [...problems].map((r) => r.current);
      let left = fields.length;
      let first: { y: number; field: Target } | null = null;
      const measured = (field: Target, y: number) => {
        if (field && (!first || y < first.y)) first = { y, field };
        if (--left === 0 && first) showBlock.current(first.field);
      };
      for (const f of fields) if (f) f.measureInWindow((_x, y) => measured(f, y)); else measured(null, 0);
    }));
  }).current;
  useEffect(() => {
    pages.add(goToProblem);
    return () => void pages.delete(goToProblem);
  }, [goToProblem]);

  return (
    <PageMovesContext value={moves}>
      <ProblemContext value={problems}>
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
      </ProblemContext>
    </PageMovesContext>
  );
}
