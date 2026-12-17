import { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PagerView from 'react-native-pager-view';
import { Navigator } from 'expo-router';
import { TabContext, useTabTrigger } from 'expo-router/ui';
import { haptic } from '../lib/haptics';
import { TABS, tabsToRender } from './tabs';

const ORDER: readonly string[] = TABS.map((tab) => tab.name);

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
 * a fresh start a neighbour never opened slides in empty and draws as the swipe settles; from then
 * on it is there.
 */
export function SwipeTabSlot() {
  const { state, descriptors } = Navigator.useContext();
  // Only its switchTab is used; the name it asks for is any tab's.
  const { switchTab } = useTabTrigger({ name: ORDER[0]! });
  const focused = Math.max(0, ORDER.indexOf(state.routes[state.index]?.name ?? ''));
  const pager = useRef<PagerView>(null);
  // The page the pager shows, so a switch it caused doesn't turn it again; and the tab a swipe asked
  // the router for, until the router has it (a second swipe can settle before the first commits).
  const page = useRef(focused);
  const asked = useRef<number | null>(null);
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(() => new Set(tabsToRender(focused, ORDER.length)));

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
    }
  }, [focused]);

  return (
    <PagerView
      ref={pager}
      style={styles.fill}
      initialPage={focused}
      offscreenPageLimit={1}
      overdrag={false}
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
            {descriptor && drawn.has(i) ? <TabContext.Provider value={descriptor.options}>{descriptor.render()}</TabContext.Provider> : null}
          </View>
        );
      })}
    </PagerView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
