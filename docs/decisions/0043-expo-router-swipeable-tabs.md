# 0043 — The tabs on Expo Router's swipeable tabs

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0044 (the skeleton) · **Builds on:** 0018, 0032, 0042 · **Supersedes:** 0041 on swiping between tabs (`SwipeTabSlot`); 0018 on headless `expo-router/ui` tabs; 0042 on how the skeleton and the spotlight get the pager's state

**Swiping is off (0064); the rest stands.**

## Context
Swiping between tabs (0041) was our own code: headless `expo-router/ui` tabs, a `PagerView` beside
them, and refs and effects keeping the pager and the router in step, with the pane's spotlight fed
from the pager's events through a shared value (0042). The user found taps on the pane had stopped
switching tabs and the spotlight was out of step with the screen, and asked for an overhaul, since
the code for this was hand-rolled.

## Decision
- **Navigator.** `(tabs)/_layout.tsx` uses Expo Router's own swipeable tabs, `expo-router/js-top-tabs`
  (`TopTabs`: react-native-tab-view over react-native-pager-view), with `tabBarPosition="bottom"`
  and `ui/ControlPane` as its `tabBar`, and `backBehavior="initialRoute"` so Back from another tab
  returns to Dashboard, as the headless tabs did. A swipe and a tap are one navigator's state; nothing of ours
  syncs a pager and a router. `react-native-tab-view` 4.3.5 is added (JavaScript only; Expo Router
  names `^4.3.0`).
- **Taps.** A pane button emits `tabPress` (preventable) and then calls the tab view's `jumpTo`, as
  the library's own tab bar does; a long press emits `tabLongPress`. The `go` haptic plays when the
  shown section changes, by swipe or tap.
- **Spotlight.** It reads the tab view's `position` (the pager's page, fractional mid-swipe, driven
  by the native animated driver): the band's offset is `(position − index) × button width` and the
  raised button's light is `position` interpolated to 1 on its index and 0 a tab away. Nothing of
  ours writes the position, so the light is where the screen is.
- **Skeleton.** Tabs are `lazy`: a tab draws when first visited, and until then the tab view shows
  its `lazyPlaceholder`, `ui/TabSkeleton` (without `lazy`, Expo Router preloads every tab at
  launch). The tab view keeps a skeleton for every tab not visited, but only those beside the open
  tab can slide into view, so only they pulse; they share one UI-thread pulse, which stops when
  none is beside the open tab.
- **Removed.** `navigation/SwipeTabSlot`, `navigation/tabProgress`, `tabsToRender` and `litShare`.

## Consequences
- The pane is a tab bar: it gets the navigator's state and `position`, and needs a button for each
  route in `navigation/tabs.ts` (a route without one throws).
- A sideways scroll inside a tab (a Library shelf) still takes the swipe first.
