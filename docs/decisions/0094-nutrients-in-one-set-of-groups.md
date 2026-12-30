# 0094 — Nutrients are shown in one set of groups, in one order

**Date:** 2026-12-30 · **Status:** accepted · **Changes:** 0055 (the Nutrients sheet and the food form)

## Context
"can u make sure the nutrients wherever displayed in the app are grouped and organized" (the user). Up to 42 nutrients stood in one run, in the order of the database's columns (omega-3 after choline, carbohydrate after cholesterol), and the food form, the day's bars and the pins each had an order of their own.

## Decision
- **`NUTRIENT_GROUPS` (`packages/shared/src/diet/nutrients.ts`) is the only order people see.** Macros (energy, protein, carbohydrate, fat, fibre) · Sugars and fats · Minerals · Vitamins · Other (water, alcohol, caffeine). A screen asks `groupNutrients(ids)` or `orderNutrients(ids)`; a group with nothing to show is left out. A nutrient in no group fails the type check, one in two a test.
- **What the groups rest on.** Macros first, in the order the app and Indian labels use: energy, protein, carbohydrate, fat; then the parts a label lists under them (sugars, saturated and trans fat). Minerals and vitamins are the groups of the Dietary Reference Intakes: major minerals (sodium first, as on labels) before trace ones, vitamins A to K, then B1 to B12, choline with the vitamins.
- **`NUTRIENTS` keeps the order of the columns.** It seeds the database's `nutrients` table and orders agents' output, where only the key matters. Moving it would rewrite both for nothing.
- **The food form shows what is on nearly every label;** More opens the rest of each group in its place with the groups' names, so a field never moves elsewhere.
- **A long choice can have parts:** `PickerOption.group` names them in the picker, `ChipWrap title` over chips, `GroupName` in a group of rows.
- Pinned nutrients stay on top of the Nutrients sheet, in the same order, and are not repeated below.

## Consequences
- A new nutrient is added at the end of `NUTRIENTS` and to a group; every screen follows.
- Exported files keep their columns, and the target calculator's workings the order of the calculation (carbohydrate is what protein and fat leave).
