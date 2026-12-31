# 0115 — One face for words and numbers, and one type scale

**Date:** 2026-12-31 · **Status:** accepted · **Replaces:** the display face and sizes of 0032 and 0074

## Context
The user, on Sleep and Progress: "ITS THE UNPROFESSIONAL DISTRACTING FONT AND MASSIVE TEXT ALING WITH VISUAL IMBALANCE", "this entire card isnt visually balanced", "where are the sleep graphs? and i dont want to see so many buttons. i want to ADD tags from a list instesd of on off buttons", "and these should be sliders". Numbers were set in a black condensed poster face beside Barlow, at up to 40 px, and sixteen sizes stood in screens of their own. The glows and the glass stay: the user asked for them.

## Decision
- **Barlow for everything.** Numbers are bold with digits of one width, so rolling digits, clocks and columns line up.
- **One scale, by name, in the theme** (`type`): 11, 12, 13, 16, 18, 22, 28, and 44 for a clock that is a whole page. `look.test.ts` refuses a size written on a screen.
- **Figures of one card share one size** (`useOneSize`) and stand in equal columns (`StatGrid`, `ui/Columns`).
- **Weeks of anything** (`WeeksCard`): the figures two and two, each on a line that is lit when it is the one drawn; the chart over the card's full width, a slot for each week, low quiet bars for weeks with nothing. No figure twice: a week says its own only once its bar is tapped.
- **Sleep:** how long you slept leads once, against the target, with the clock times in three columns under it; the last seven nights as bars against the target; tags as what is on plus one list to add from (`PickedChips`); one button in a solid bar at the foot.
- **Check-in:** how rested and how good on a line of five steps (`StepSlider`), which has no answer until it is touched. The values are the same 1 to 5.
- **The selector's pill slides** (`Segmented`), on the UI thread from the tap on, and follows a finger drawn across it.
- **`scripts/device/sizes.mjs`** looks at 47 screens at four settings of screen zoom, text size and bold text, at their top and their end, and fails on words cut, on each other or crowded, on an icon or a field's button off its middle, and on an empty end (`shape.mjs`).

## Consequences
- Big Shoulders has no user left. The font file stays in the app until its next build.
