import { createContext, use, useCallback, useRef, type ComponentRef, type ReactNode } from 'react';
import { View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewProps, type KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeypadHost } from './Keypad';

type Reveal = (field: ComponentRef<typeof View> | null) => void;
const RevealContext = createContext<Reveal | null>(null);
/** For keypad fields: scroll me above the pad (no-op outside a KeypadScrollView). */
export const useRevealAbovePad = () => use(RevealContext);

/**
 * ScrollView for screens with keypad fields and system-keyboard fields (notes) mixed.
 *
 * - App keypad: while it is open, the pad's height is added at the end (so the last field can
 *   scroll above it) and the focused field is scrolled into view. Known height, no guessing.
 * - System keyboard: react-native-keyboard-controller's KeyboardAwareScrollView keeps the focused
 *   input (and its caret, as a note grows) above the keyboard, frame by frame
 *   (https://kirillzyusko.github.io/react-native-keyboard-controller/docs/api/components/keyboard-aware-scroll-view).
 */
export function KeypadScrollView({ children, onScroll, ...props }: KeyboardAwareScrollViewProps & { children?: ReactNode }) {
  const t = useTheme();
  const host = useKeypadHost();
  const win = useWindowDimensions();
  const ref = useRef<KeyboardAwareScrollViewRef>(null);
  const y = useRef(0);
  const padH = host?.height ?? 0;

  const reveal = useCallback<Reveal>(
    (field) => {
      // Two frames: the pad spacer is laid out first, so scrolling down is never clamped.
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          field?.measureInWindow((_x, fy, _w, fh) => {
            const limit = win.height - padH - t.space.lg;
            const over = fy + fh - limit;
            if (over > 0) ref.current?.scrollTo({ y: y.current + over, animated: true });
          }),
        ),
      );
    },
    [padH, t.space.lg, win.height],
  );

  return (
    <RevealContext value={reveal}>
      <KeyboardAwareScrollView
        ref={ref}
        bottomOffset={t.space.lg}
        // The app keypad closes the system keyboard; scrolling back then would undo its own reveal.
        disableScrollOnKeyboardHide
        scrollEventThrottle={16}
        {...props}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          y.current = e.nativeEvent.contentOffset.y;
          onScroll?.(e);
        }}
      >
        {children}
        {host?.open ? <View style={{ height: padH }} /> : null}
      </KeyboardAwareScrollView>
    </RevealContext>
  );
}
