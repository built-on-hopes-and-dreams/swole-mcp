import { createContext, use, useCallback, useEffect, useRef, useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, View as Space, type ScrollViewProps } from 'react-native';
import Animated, { useAnimatedRef, useEvent, useSharedValue, type ScrollEvent } from 'react-native-reanimated';
import { useStore } from 'zustand';
import type { TabName } from '../../navigation/tabs';
import { LEAST_PX } from './hide';
import { useTheme } from '../../theme/ThemeProvider';
import { hasTop, pageAt, pillStays, tooShort } from './pill';
import { pillDrop } from './room';

/** The tab whose page this is; none on every other page. */
export const TabPage = createContext<TabName | null>(null);

type View = ComponentRef<typeof Animated.ScrollView>;
/** What reanimated's own scroll hooks use to hear a view's events on the UI thread beside the page's `onScroll`. */
type Heard = { workletEventHandler: { registerForEvents: (tag: number) => void; unregisterFromEvents: (tag: number) => void } };

/**
 * The scroll view of every tab's page (ADR 0106), the one place the tabs' pill follows: it hears the page on the UI thread, and takes it
 * to its top when its tab is tapped again. The pill is away at the end of a page, so the end keeps no room for it; only where it stays (a
 * page that hardly scrolls, a screen reader, less motion) does the page end higher, clear of it.
 */
export function TabScrollView({ ref, onLayout, children, ...props }: ScrollViewProps & { ref?: Ref<View> }) {
  const tab = use(TabPage)!;
  const drop = pillDrop(useTheme().space.sm);
  const always = useStore(pillStays, (s) => s.always);
  const [short, setShort] = useState(false);
  const kept = always || short ? drop : 0;
  const keeps = useSharedValue(0);
  const own = useAnimatedRef<View>();
  const heard = useEvent<ScrollEvent>(
    (e) => {
      'worklet';
      pageAt(tab, e.contentOffset.y, e.contentSize.height - keeps.value - e.layoutMeasurement.height);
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
  const pad = Number(StyleSheet.flatten(props.contentContainerStyle)?.paddingBottom ?? 0);
  const sized = (now: Partial<typeof size.current>) => {
    size.current = { ...size.current, ...now };
    if (!size.current.page || !size.current.room) return;
    const hardly = size.current.page - size.current.room < LEAST_PX;
    setShort(hardly);
    if (hardly) tooShort(tab);
  };
  return (
    <Animated.ScrollView
      {...props}
      ref={both}
      onLayout={(e) => {
        sized({ room: e.nativeEvent.layout.height });
        onLayout?.(e);
      }}
    >
      {children}
      {/* Where the page's own end lies says how far it scrolls without the room kept, so keeping it never changes whether it is needed. */}
      <Space
        collapsable={false}
        style={{ height: kept }}
        onLayout={({ nativeEvent: { layout } }) => {
          keeps.value = layout.height;
          sized({ page: layout.y + pad });
        }}
      />
    </Animated.ScrollView>
  );
}
