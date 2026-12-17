import { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View, type NativeSyntheticEvent } from 'react-native';
import PagerView, { type PageScrollStateChangedNativeEventData, type PagerViewOnPageScrollEventData } from 'react-native-pager-view';
import Animated, { useEvent, useSharedValue, withTiming } from 'react-native-reanimated';
import { Navigator } from 'expo-router';
import { TabContext, useTabTrigger } from 'expo-router/ui';
import { haptic } from '../lib/haptics';
import { TabSkeleton } from '../ui/TabSkeleton';
import { useTheme } from '../theme/ThemeProvider';
import { useTabProgress } from './tabProgress';
import { TABS, tabsToRender } from './tabs';

const ORDER: readonly string[] = TABS.map((tab) => tab.name);

const AnimatedPager = Animated.createAnimatedComponent(PagerView);

/**
 * The tab screens side by side in a native pager (ADR 0041), in place of expo-router's TabSlot:
 * swipe left or right to the next tab, as in Instagram, or tap the pane as before. The pager and
 * the router stay one: a swipe that settles on a page switches the router's tab (the pane lights
 * it), and a tap or a link that switches the tab turns the pager to it without sliding. A sideways
 * scroll inside a page (a Library shelf, the calendar's months) moves first; the pager takes the
 * swipe only where nothing inside does.
 *
 * The open tab and its neighbours are drawn, so the next one is there as it slides in; a tab once
 * drawn stays, as with TabSlot. The router only has a tab's screen once it has been opened, so on
 * a fresh start a neighbour never opened slides in as `TabSkeleton` (its frame, pulsing) and its
 * real page replaces it as the swipe settles; from then on it is there (ADR 0042).
 *
 * The pager's position goes to `useTabProgress` on the UI thread while a finger moves it, so the
 * pane's highlight slides with the swipe; a tap or a link eases it to the new tab instead.
 */
export function SwipeTabSlot() {
  const { state, descriptors } = Navigator.useContext();
  // Only its switchTab is used; the name it asks for is any tab's.
  const { switchTab } = useTabTrigger({ name: ORDER[0]! });
  const focused = Math.max(0, ORDER.indexOf(state.routes[state.index]?.name ?? ''));
  const t = useTheme();
  const progress = useTabProgress();
  // True from the finger going down on the pager until it comes to rest: only then does the
  // pager's scroll move the highlight (a tap turns the pager without sliding, and eases it). Both
  // events are handled on the UI thread, so the first scroll of a drag is never missed.
  const swiping = useSharedValue(false);
  // As react-native-pager-view's own Reanimated example does.
  const onPager = useEvent<NativeSyntheticEvent<PagerViewOnPageScrollEventData & Partial<PageScrollStateChangedNativeEventData>>>(
    (e) => {
      'worklet';
      if (e.eventName.endsWith('onPageScrollStateChanged')) {
        if (e.pageScrollState === 'dragging') swiping.value = true;
        else if (e.pageScrollState === 'idle') {
          swiping.value = false;
          // Rest exactly on a page, whatever the last scroll event said.
          progress.value = Math.round(progress.value);
        }
      } else if (swiping.value) progress.value = e.position + e.offset;
    },
    ['onPageScroll', 'onPageScrollStateChanged'],
  );
  const pager = useRef<PagerView>(null);
  // The page the pager shows, so a switch it caused doesn't turn it again; and the tab a swipe asked
  // the router for, until the router has it (a second swipe can settle before the first commits).
  const page = useRef(focused);
  const asked = useRef<number | null>(null);
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(() => new Set(tabsToRender(focused, ORDER.length)));

  // The highlight starts on the tab the app opened on (a link can open another than Dashboard).
  useLayoutEffect(() => {
    progress.value = focused;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, at mount

  // Before paint, so a tap on the pane shows the new tab in the same frame it lights.
  useLayoutEffect(() => {
    setDrawn((d) => {
      const next = tabsToRender(focused, ORDER.length).filter((i) => !d.has(i));
      return next.length ? new Set([...d, ...next]) : d;
    });
    if (asked.current != null) {
      // The router is catching up with a swipe: leave the pager where the finger left it.
      if (asked.current === focused) asked.current = null;
      return;
    }
    if (page.current !== focused) {
      page.current = focused;
      pager.current?.setPageWithoutAnimation(focused);
      // To a neighbour, the highlight slides over; further, it moves at once, so it doesn't light
      // the tabs in between (the raised Dashboard button) on the way.
      progress.value = Math.abs(progress.value - focused) <= 1 ? withTiming(focused, { duration: t.motion.base }) : focused;
    }
  }, [focused, progress, t.motion.base]);

  return (
    <AnimatedPager
      ref={pager}
      style={styles.fill}
      initialPage={focused}
      offscreenPageLimit={1}
      overdrag={false}
      // One worklet handler takes both events it names (scroll and scroll state), on the UI thread.
      onPageScroll={onPager}
      onPageSelected={(e) => {
        const i = e.nativeEvent.position;
        if (i === page.current) return;
        page.current = i;
        asked.current = i;
        haptic('go');
        switchTab(ORDER[i]!, {});
      }}
    >
      {ORDER.map((name, i) => {
        const route = state.routes.find((r) => r.name === name);
        const descriptor = route ? descriptors[route.key] : undefined;
        return (
          <View key={name} style={styles.fill} collapsable={false}>
            {!drawn.has(i) ? null : descriptor ? (
              <TabContext.Provider value={descriptor.options}>{descriptor.render()}</TabContext.Provider>
            ) : (
              <TabSkeleton label={TABS[i]!.label} index={i} />
            )}
          </View>
        );
      })}
    </AnimatedPager>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
