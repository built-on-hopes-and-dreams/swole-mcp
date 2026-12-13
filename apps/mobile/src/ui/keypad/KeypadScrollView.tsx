import { createContext, use, useCallback, useRef, type ComponentProps, type ComponentRef } from 'react';
import { ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeypadHost } from './Keypad';

type Reveal = (field: ComponentRef<typeof View> | null) => void;
const RevealContext = createContext<Reveal | null>(null);
/** For keypad fields: scroll me above the pad (no-op outside a KeypadScrollView). */
export const useRevealAbovePad = () => use(RevealContext);

/**
 * ScrollView for screens with keypad fields. While the pad is open it adds the pad's height at
 * the end (so the last field can scroll above it) and scrolls the focused field into view.
 * Our pad has a known height, so no keyboard events or guessing are involved.
 */
export function KeypadScrollView({ children, onScroll, ...props }: ComponentProps<typeof ScrollView>) {
  const t = useTheme();
  const host = useKeypadHost();
  const win = useWindowDimensions();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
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
      <ScrollView
        ref={ref}
        scrollEventThrottle={16}
        {...props}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          y.current = e.nativeEvent.contentOffset.y;
          onScroll?.(e);
        }}
      >
        {children}
        {host?.open ? <View style={{ height: padH }} /> : null}
      </ScrollView>
    </RevealContext>
  );
}
