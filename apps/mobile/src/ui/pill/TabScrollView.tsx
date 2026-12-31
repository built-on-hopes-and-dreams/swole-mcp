import { createContext, use, useCallback, useEffect, useRef, type ComponentRef, type Ref } from 'react';
import type { ScrollViewProps } from 'react-native';
import Animated, { useAnimatedRef, useEvent, type ScrollEvent } from 'react-native-reanimated';
import type { TabName } from '../../navigation/tabs';
import { LEAST_PX } from './hide';
import { hasTop, pageAt, tooShort } from './pill';

/** The tab whose page this is; none on every other page. */
export const TabPage = createContext<TabName | null>(null);

type View = ComponentRef<typeof Animated.ScrollView>;
/** What reanimated's own scroll hooks use to hear a view's events on the UI thread beside the page's `onScroll`. */
type Heard = { workletEventHandler: { registerForEvents: (tag: number) => void; unregisterFromEvents: (tag: number) => void } };

/**
 * The scroll view of every tab's page (ADR 0106), the one place the tabs' pill follows: it hears the page on the UI thread, and takes it
 * to its top when its tab is tapped again.
 */
export function TabScrollView({ ref, onContentSizeChange, onLayout, ...props }: ScrollViewProps & { ref?: Ref<View> }) {
  const tab = use(TabPage)!;
  const own = useAnimatedRef<View>();
  const heard = useEvent<ScrollEvent>(
    (e) => {
      'worklet';
      pageAt(tab, e.contentOffset.y, e.contentSize.height - e.layoutMeasurement.height);
    },
    ['onScroll'],
  ) as unknown as Heard;
  useEffect(
    () =>
      own.observe((tag) => {
        if (!tag) return;
        heard.workletEventHandler.registerForEvents(tag as number);
        return () => heard.workletEventHandler.unregisterFromEvents(tag as number);
      }),
    [own, heard],
  );
  useEffect(() => hasTop(tab, () => own.current?.scrollTo({ y: 0, animated: true })), [tab, own]);
  const both = useCallback(
    (v: View | null) => {
      own(v as never);
      if (typeof ref === 'function') ref(v);
      else if (ref) ref.current = v;
    },
    [own, ref],
  );
  // A page that got shorter (a section closed) may have nothing left to scroll, and then no scroll says so.
  const size = useRef({ page: 0, room: 0 });
  const sized = (now: Partial<typeof size.current>) => {
    size.current = { ...size.current, ...now };
    if (size.current.page - size.current.room < LEAST_PX) tooShort(tab);
  };
  return (
    <Animated.ScrollView
      {...props}
      ref={both}
      onContentSizeChange={(w, h) => {
        sized({ page: h });
        onContentSizeChange?.(w, h);
      }}
      onLayout={(e) => {
        sized({ room: e.nativeEvent.layout.height });
        onLayout?.(e);
      }}
    />
  );
}
