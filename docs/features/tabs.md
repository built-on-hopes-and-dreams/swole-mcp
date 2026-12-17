# Bottom tabs (control pane)

**Status:** in progress (Dashboard live; the other four are placeholders)
**Owner area:** mobile | shared

## What
Five tabs in a bottom control pane: Network, Lifestyle, Dashboard, Progress, Library. The app
opens on Dashboard, the raised button in the middle. Swipe left or right to the next tab, or tap
its button (ADR 0043). Dashboard shows a month of training as a calendar: tap a day for what was
done on it, then a workout to open it. The other tabs say what they will hold.

## Where
- mobile: `apps/mobile/src/app/(app)/(main)/(tabs)/` (layout + one file per tab; Dashboard is `index.tsx`)
- mobile: `apps/mobile/src/navigation/tabs.ts` (order, labels, glyphs, raised)
- mobile: `apps/mobile/src/ui/ControlPane.tsx`, `ui/PlannedList.tsx`, `features/tabs/TabPlaceholder.tsx`
- mobile: `apps/mobile/src/ui/TabSkeleton.tsx` (unopened tab), `features/calendar/` (Home's calendar, month by arrows)
- shared: `packages/shared/src/theme.ts` (glyph slots `tab.*`); art in `apps/mobile/src/theme/glyphs.tsx`

## Planned per tab
- Network: friends.
- Lifestyle: diet, sleep, body measurements.
- Dashboard: summary, calendar, start workout, heatmap.
- Progress: workout history, analysis.
- Library: templates, routines, exercises.

## Decisions
- Expo Router's swipeable tabs (`expo-router/js-top-tabs`: react-native-tab-view over react-native-pager-view) with the bar at the bottom and our `ControlPane` as the bar, so swipes and taps are one navigator's state (ADR 0043). The spotlight uses `@react-native-masked-view/masked-view` (native, ADR 0042).
- The selected tab is lit by a spotlight that only colours its glyph and label: a soft-edged accent band seen through their shapes (masked view), placed by the tab view's own `position`, so it slides with a swipe and is always where the screen is, so mid-swipe it lights part of two tabs. The raised Dashboard button's accent fill, glow and dark glyph fade in with the same spotlight. Switching section plays the `go` haptic (ADR 0032, 0042).
- A tab never opened yet slides in as `ui/TabSkeleton` (the tab view's lazy placeholder: its frame and a few blocks; one UI-thread pulse, only for skeletons beside the open tab) until it opens (ADR 0042, 0043).
- Pushed screens (workout, profile, exercise) live in the `(main)` stack above the tabs and cover the pane.

## Gotchas
- The pane's outer view is taller than its surface so the raised button stays inside its parent's
  bounds; Android drops touches outside a parent's bounds.
- Anything docked to the bottom of a tab screen must sit above `CONTROL_PANE_HEIGHT`.
- A sideways scroll inside a tab (a Library shelf) takes the swipe before the pager does.
- A new tab needs a route file, an entry in `navigation/tabs.ts` and a `tab.*` glyph in every theme.
