# Bottom tabs (control pane)

**Status:** in progress (Dashboard, Lifestyle, Progress and Library live; Network is friends)
**Owner area:** mobile | shared

## What
Five tabs in a bottom control pane: Network, Lifestyle, Dashboard, Progress, Library. The app
opens on Dashboard, the raised button in the middle. Swipe left or right to the next tab, or tap
its button (ADR 0043). Dashboard shows a month of training as a calendar: tap a day for what was
done on it, then a workout to open it; under each day, marks for food (outlined while logged, filled
once the day is complete), sleep and a weigh-in. Lifestyle shows one day of food, sleep, body and
steps (behind the health-data consent on first use). Progress leads with the Workouts shelf, then
Training, Body, Diet, Sleep and Together over 4 or 12 weeks.

## Where
- mobile: `apps/mobile/src/app/(app)/(main)/(tabs)/` (layout + one file per tab; Dashboard is `index.tsx`)
- mobile: `apps/mobile/src/navigation/tabs.ts` (order, labels, glyphs, raised)
- mobile: `apps/mobile/src/ui/ControlPane.tsx`, `ui/PlannedList.tsx`, `features/tabs/TabPlaceholder.tsx`
- mobile: `apps/mobile/src/ui/TabSkeleton.tsx` (`TabBody`: a tab's content, a skeleton until first opened), `features/calendar/` (Home's calendar, month by arrows; `MonthPage.tsx`, `marks.ts` lifestyle marks)
- mobile: `features/progress/` (`sections.tsx` Training, Body, Diet, Sleep, Together; `lifts.ts` lifts to follow, phone-only), `app/(app)/(main)/progress/lifts.tsx`, `ui/WeekBars.tsx`, `ui/ScatterChart.tsx`
- shared: `progress.ts` (weeks, weekly training and where the work went, weekly diet and sleep, relative strength, sessions against the night before)
- shared: `packages/shared/src/theme.ts` (glyph slots `tab.*`); art in `apps/mobile/src/theme/glyphs.tsx`

## Per tab
- Network: friends.
- Lifestyle: food, sleep, body and steps for a day (diet.md, body.md, sleep.md).
- Dashboard: summary, calendar with lifestyle marks, start workout.
- Progress: a Workouts shelf (newest ten, See all; ADR 0045); Training, the workouts' analysis (the range's workouts, sets, volume and time; volume and sets a week; medals by week; where the work went by muscle group, from the recap's own figures); Body (trend with phase and cycle shading, tracked sites as small charts, photo days), Diet (weekly intake against target and the expenditure estimate, protein per kg, steps, nutrient coverage), Sleep (daily total, efficiency, regularity, HRV by week), Together (chosen lifts' e1RM beside the weight trend, relative strength, sessions against the night before with counts).
- Library: templates, routines, exercises.

## Decisions
- Expo Router's swipeable tabs (`expo-router/js-top-tabs`: react-native-tab-view over react-native-pager-view) with the bar at the bottom and our `ControlPane` as the bar, so swipes and taps are one navigator's state (ADR 0043). The spotlight uses `@react-native-masked-view/masked-view` (native, ADR 0042).
- The selected tab is lit by a spotlight that only colours its glyph and label: a soft-edged accent band seen through their shapes (masked view), placed by the tab view's own `position`, so it slides with a swipe and is always where the screen is, so mid-swipe it lights part of two tabs. The raised Dashboard button's accent fill, glow and dark glyph fade in with the same spotlight. Switching section plays the `go` haptic (ADR 0032, 0042).
- Every tab is preloaded at launch with its real header; its content sits in `TabBody`, which shows a skeleton laid out as that tab's content until the tab is first opened (one UI-thread pulse, only for skeletons beside the open tab), then draws the content a frame after the tab is first focused (ADR 0042, 0044).
- Pushed screens (workout, profile, exercise) live in the `(main)` stack above the tabs and cover the pane.
- Progress and the calendar marks read the phone's store live (shared reads, `useLocal` on the mark tables), so what an agent logs through MCP shows as it syncs. Weeks end on today so the latest is whole; the comparison of short nights against the rest waits for `SLEEP.compareMinEach` sessions each side (ADR 0057).

## Gotchas
- The pane's outer view is taller than its surface so the raised button stays inside its parent's
  bounds; Android drops touches outside a parent's bounds.
- Anything docked to the bottom of a tab screen must sit above `CONTROL_PANE_HEIGHT`.
- A sideways scroll inside a tab (a Library or Progress shelf) takes the swipe before the pager does (`modules/nested-swipe`, Android); at the shelf's first or last card the swipe moves to the tab beside (ADR 0045).
- A new tab needs a route file, an entry in `navigation/tabs.ts` and a `tab.*` glyph in every theme.
