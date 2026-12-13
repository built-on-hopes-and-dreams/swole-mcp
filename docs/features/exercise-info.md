# Exercise info drawer

**Status:** in progress (About + History done; Stats is a placeholder for the stats feature)
**Owner area:** mobile

## What
The (i) on a workout card or an add/replace row opens a bottom drawer for that exercise. It has three tabs:
- **About:** photo, target muscles with their shares, and how-to.
- **Stats:** not built yet.
- **History:** every finished workout that included the exercise, with its done sets.

## Where
- route: `app/(app)/(main)/exercise/[id].tsx` (`?user=` optional; defaults to the signed-in user).
- data: `features/workout/history.ts` `useExerciseHistory` (SQLite `json_each` over the workout docs).
- kit: `ui/drawer/Drawer` (+ `DRAWER_SCREEN` options), `ui/Tabs`, `ui/IconButton`; `info` glyph slot.
- catalog: `CatalogExercise.description` / `imageUrl` (from `data/exercises/exercises.json`).

## Decisions
- Stats and history belong to one lifter, named in the tabs ("Your stats"). History reads only the
  local, per-user db. Another user's history comes from the API later, never from this db.
- Drawer = `transparentModal` route + our own Reanimated motion: Expo Router modals have no
  drag-to-dismiss on Android. Drag the grab bar or header down, tap the scrim, or press back.
  Content closes it with `useDrawer().close(after)`.
- Add/replace exercise uses the same Drawer.

## Gotchas
- `ActiveWorkoutBar` renders above the stack. Hide it on drawer routes or it covers the drawer.
- Images hotlink GitHub raw. On the emulator they fail behind Norton (TLS interception), and the slot collapses.
