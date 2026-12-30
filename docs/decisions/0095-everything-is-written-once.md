# 0095 — Everything in the app is written once

**Date:** 2026-12-30 · **Status:** accepted · **Extends:** 0074 (the look comes from the kit)

## Context
"why each screen needs a seperate change, why is every code duplicated" (the user).
The kit (0074) held the look of a row, a field and a card, but what stands *in* them was written out screen by screen: 16 editors each kept their own form, its reload and its Save and Delete; the exercise and superset cards were the same card twice; so were the food searches, the template lists, both body readings, the reminders' scheduling and the charts' frames. One change of mind meant one edit per copy, and a missed copy looked like a fault.

## Decision
- **A layout or a behaviour that stands in two places becomes a part both use.** Parts of any screen live in `ui/`; parts of one subject in its `features/` folder.
- **A copy fails the checks.** `scripts/check/copies.mjs` reads every file of the app and fails on 45 tokens in a row (three to six lines) that stand in two places, whatever their layout or comments. It runs with the type checks and the tests, and has no list of exceptions.
- **Editors** are `useLiveForm` with `EditorPage` or `EditorDrawer` (`features/live`). Pages of one saved thing are `LivePage`, with `EditAndMore` under them.
- **Workout cards** are `PlanCard`; body readings `ReadingEditor`; foods found by search `FoodAdder` with `FoodAmounts`; template lists `TemplateRows` and `StarterRows`; values picked on wheels `PickField` and `DurationWheels`; charts over two axes `PlotFrame`; a camera's permission `CameraGate`.
- **Behaviour too:** a saved thing's edits go through `runEdits`, reminders through `scheduleInStep` and `oneAtATime`, search vectors through `data/vectors`.

## Consequences
- A change to how an editor, a card or a list looks or behaves is one edit.
- The check compares names as they are written: the same layout under other variable names or with other wording passes it. Reviews still look for those. A menu of `NavRow`s or a glyph's paths repeat by nature and are left alone.
