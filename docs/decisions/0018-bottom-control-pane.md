# 0018 — Bottom control pane with headless router tabs

**Date:** 2026-12-13 · **Status:** accepted, partly superseded by 0041 (a native pager draws the tab screens in place of `TabSlot`), partly superseded by 0043 (swipeable tabs, not headless) 

## Context
The app grows from one home screen into five sections: Network, Lifestyle, Dashboard, Progress,
Library. Dashboard is the home screen and must open first even though it sits in the middle, with
its button raised so the bar reads as a control pane. Every element must take its look and glyphs
from the theme (0002) and follow the UI rules (now 0032, bold and high-energy).

Expo Router 58 offers three tab layouts (https://docs.expo.dev/router/advanced/tabs/,
https://docs.expo.dev/router/advanced/native-tabs/, https://docs.expo.dev/router/advanced/custom-tabs/):
- `expo-router/native-tabs`: the platform's own tab bar. Can't raise one item or draw our glyphs
  in a theme-shaped pane.
- `expo-router/js-tabs`: React Navigation's bottom tabs; restyling means a custom `tabBar` on top
  of its own layout and inset rules.
- `expo-router/ui` (headless): `Tabs`, `TabSlot`, `TabList`, `TabTrigger` handle routing, state
  and Back; the bar is any component we render.

## Decision
- Use the headless tabs from `expo-router/ui` in `app/(app)/(main)/(tabs)/_layout.tsx`.
- The bar is a kit component, `ui/ControlPane.tsx` (`ControlPane` + `PaneButton`), styled only
  from theme tokens; tab icons are theme glyph slots `tab.*`.
- The tab list (order, labels, glyphs, which is raised) lives in one place, `navigation/tabs.ts`.
- `unstable_settings.initialRouteName = 'index'` opens Dashboard and makes Back from another tab
  return to it. The `(main)` stack sets `(tabs)` as its base so pushed screens cover the pane.
- No new native code: only JavaScript and react-native-screens, which the app already has.

## Consequences
- Selected tab is lit in the accent, others muted (0032; a sliding spotlight since 0042).

**Amended 2026-12-13:** at the user's request the selected tab uses the accent (raised button:
accent fill with an `onAccent` glyph). An exception to 0017's accent rule for navigation state.
- Overlays docked to the bottom on a tab screen (the active workout bar) add `CONTROL_PANE_HEIGHT`.

**Amended 2026-12-17 (0032):** the raised button is the accent gradient with its glow; switching
section plays the `go` haptic.
