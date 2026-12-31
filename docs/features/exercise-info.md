# Exercise info drawer

**Status:** done (other lifters' tabs come with friends)
**Owner area:** mobile

## What
The (i) on a workout card or an add/replace row, or a row in Library > Exercises, opens a bottom drawer for that exercise. It has three pages, turned by a sideways swipe or their tab (ADR 0066), each keeping its scroll place:
- **About:** photo, the muscles it works grouped by body area with each group's and muscle's share (the same block as a workout's summary, ADR 0040), how-to, "Replaced by …" for a retired exercise, and Your settings (pinned note, unit per column, rest after each set, progression rule, the timer its sets are timed with). Your own exercises get Edit.
- **Stats:** a chip per performance metric, now and best, a chart of each session's best (tap a point to see and open that workout), the top 3 with medals, medal counts, then sessions, sets, volume, first and last (docs/features/performance.md).
- **History:** every finished workout that included the exercise, with its done sets and the medals they hold (`features/workout/SessionCard.tsx`). A tap opens that workout at this exercise, over the drawer, so Back returns here, also during a running workout (ADR 0103).

## Where
- route: `app/(app)/(main)/exercise/[id].tsx` (`?user=` optional; defaults to the signed-in user).
- data: `features/workout/history.ts` `useExerciseHistory` (SQLite `json_each` over the workout docs).
- kit: `ui/drawer/Drawer` (+ `DRAWER_SCREEN` options), `ui/Tabs`, `ui/IconButton`; `info` glyph slot.
- catalog: `useExercise`, `useExerciseStats`, `useFavorites` (`features/exercises/catalog.ts`). The star in the header favourites it.

## Decisions
- Stats and history belong to one lifter, named in the tabs ("Your stats"). History reads only the
  local, per-user db. Another user's history comes from the API later, never from this db.
- Drawer = `transparentModal` route + our own Reanimated motion: Expo Router modals have no
  drag-to-dismiss on Android. Drag the grab bar or header down, tap the scrim, or press back.
  Content closes it with `useDrawer().close(after)`. It handles Back only while it is in front, and
  removes its own route, not the top one (ADR 0080).
- Add/replace exercise uses the same Drawer.

## Gotchas
- `ActiveWorkoutBar` renders above the stack. Hide it on drawer routes or it covers the drawer.
- Photos come from the `exercise-images` bucket (`npm run catalog:images`, ADR 0028). A missing photo collapses the slot.
