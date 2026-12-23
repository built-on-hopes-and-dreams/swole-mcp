# 0041 — Home's training calendar and swiping between tabs

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0045 (a shelf hands the swipe to the tabs at its end; recent workouts are in Progress, not Library), partly superseded by 0042 (skeleton for an unopened tab, pane highlight follows the swipe), swiping superseded by 0043 · **Builds on:** 0008, 0018, 0030, 0032, 0038, 0040 · **Supersedes:** 0018 on `TabSlot` drawing the tab screens

**Swiping between tabs: superseded by 0064. What follows the calendar: 0067.**

## Context
The user asked for Home without its Recent workouts list, with a monthly calendar in its place
that shows what was done each day (how to show it was left to us); tapping a day shows that
day's workout, and tapping the workout opens it the usual way. They also asked that the bottom
tabs change with a left or right swipe, as in Instagram, as well as with a tap.

## Decision
- **Calendar** (`features/calendar`). `TrainingCalendar` replaces Recent on Home. A month is six
  weeks from Monday (`month.ts` `monthGrid`), so every month is as tall and a swipe between them
  doesn't jump. A trained day is filled from the surface towards the accent in four steps, by its
  done sets against the busiest day the page shows (`effortOf`, colours from `mixColor`, the day's number
  in whichever of `ink` and `onAccent` reads better on the fill, by `contrastRatio`); a dot per
  workout (up to three) sits under the number; today has an accent outline and the chosen day an
  ink one; later days can't be chosen. A line above the grid counts the month's workouts and days.
  Arrows beside the month's name step back to the month of the first workout and forward to
  this one. The month does not scroll sideways, so a sideways swipe on Home changes the tab. Under the grid, the chosen day (today at first): each workout as a card
  with its name, start time, length, headline number and the three muscle groups it worked most,
  its best medal; a tap opens `workout/history/[id]`, as a row of the workout list does. Days are
  the phone's time zone (`deviceTimeZone`, `dateKeyAt`). The "waiting to sync" count moves to the
  calendar's head.
- **Live.** Every part reads the local db through `useLocal` on `workouts`
  (`useMonthWorkouts`, `useFirstWorkoutStart`), so a workout an agent logs, changes or deletes
  through MCP shows as it syncs; the day's cards are `AgentRow`s, and `AgentAdding` under the grid
  shows a workout an agent is logging, whichever day is chosen.
- **Swipe between tabs** (`navigation/SwipeTabSlot`). The tab screens sit in
  `react-native-pager-view` (Expo SDK 58's pinned 9.0.7, a native module) in place of `TabSlot`,
  inside the same headless `Tabs`, so the pane, the routes and the haptic stay. A swipe that
  settles switches the router's tab through `useTabTrigger().switchTab`; a tap or a link turns the
  pager without sliding, before paint. While the router catches up with a swipe the pager is left
  alone, so two quick swipes don't jump back. The open tab and its neighbours are drawn
  (`tabsToRender`); the router has a tab's screen only once it has been opened, so on a fresh start
  a neighbour never opened slides in empty and draws as the swipe settles. A sideways scroll inside
  a page moves first: a Library shelf scrolls, and the pager takes a swipe that starts anywhere else.

## Consequences
- Adding the pager needs a native rebuild of the app.
- A swipe that starts on a Library shelf scrolls that shelf, not the tab, also at its end.
- The pane lights the new tab when the swipe settles, not during the drag.
- Drawn tabs stay mounted and laid out off screen (TabSlot detached them).
- Not yet checked on a device.
- Recent workouts are reached from the calendar and from Library > Finished workouts.
