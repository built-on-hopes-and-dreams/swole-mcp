# 0077 — A quieter running workout, and lighter backdrops

**Date:** 2026-12-25 · **Status:** accepted · **Builds on:** 0036, 0074, 0076 · **Supersedes:** 0045 and 0040 on the open card's and Add set's outlines; 0036 on volume and PRs stacked beside the progress; 0057's departure 4 (Fuel and rest on the running workout)

## Context
After the slanted edge went, the user picked three more changes to the running workout, and asked for less blur and less darkening when popups or inputs open, anywhere in the app. Behind a sheet about three quarters of the page was covered, behind a list 60% (72% in Slate).

## Decision
- **No outline on an open exercise.** `cardPanel` outlines a card only once every set is done (green). An open card is known by its shadow and its sets. **Add set** and Add round are accent text, as tall as a set row to the eye, 48 dp to the finger.
- **Volume and PRs are one small row beside the progress** (`StatStrip` at `type.section`, which fits or stacks itself), so the first exercise starts higher. The sets done stay the largest number.
- **Fuel and rest is on the recap and the finished workout's page only.** `FuelStrip` takes an end time; the running screen no longer reads `get_workout_fuel`. The command still answers for a running workout, for agents.
- **What is behind a layer stays readable.** The values are the theme's: `colors.scrim` (per theme), `effects.backdropBlur` (sheets, reordering) and `effects.focusDim` (the rest of the screen while a field is typed in), the scrim and the dimming about half as strong as before, the blur a fifth, since at half of it words were still smeared away. Two looks, no more: lists, wheels, menus and drawers have the scrim; sheets the scrim and the blur.
- **One component draws it.** `Backdrop` also serves the drawer and the hold menu, which had their own. Over another backdrop the scrim counts for half (`effects.scrimOver`, `ui/backdrop/layers.ts`), so a list in a sheet, or a drawer over a drawer, doesn't bring the old darkness back.
- A control under the finger or with nothing to do (`effects.held`) and the veil on a photo under "+3" (`effects.photoVeil`) have their own values, unchanged to the eye: they had borrowed the two above.

## Consequences
Tune the backdrop in `volt.ts`, `slate.ts` and `theme/measures.ts`, nowhere else.

## The header's timer ring under a sheet

The page behind a sheet is blurred live, so anything that moves on it redraws the blur over the whole page. The timer ring in the workout's header moves once per tick of its clock while a sheet covers it (`usePageCovered`), and every frame again once it is in sight. While a sheet is open the page under it is also kept as one picture on the graphics chip (`renderToHardwareTextureAndroid` in `DialogHost`), so a moving sheet, such as the big timer, doesn't draw every card behind it twice per frame.
