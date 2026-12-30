# 0094 — Nutrients stand in one component, in groups that open and close

**Date:** 2026-12-30 · **Status:** accepted · **Changes:** 0055 (the Nutrients sheet and the food form)

## Context
"can u make sure the nutrients wherever displayed in the app are grouped and organized", and after a first version that put headings on one long list: "why is it scroll", "COLAPSIBLE", "why each screen needs a seperate change, why is every code duplicated" (the user).
42 nutrients stood in one run on five screens, each with its own rows. Headings made a day's nutrients seven screens long.

## Decision
- **`features/diet/NutrientGroups` is the only place that lays nutrients out,** to read (a day, the weeks), to type (a food) and to choose (pins, a value to report). A screen says what it has; a test fails when another file lists nutrients.
- **Closed groups that say what matters.** A line each: Macros · Sugars and fats · Minerals · Vitamins · Other. The line names the pinned nutrients of the group, else what it leads with (`lead`), as a share of the reference where there is one. Pinned ones have no list of their own, so no nutrient stands twice.
- **One opens at a time, in place** (`ui/FoldGroups`), so the names stay in view and the longest, vitamins, fits a phone's screen. A form opens on macros, which hold the energy every food needs; an error opens its group.
- **An unknown is never a zero** and is said once: "–" when nothing lists it (or what lists it lists none), "+" when some food doesn't, with one line under the groups for the marks on them.
- **`NUTRIENT_GROUPS` (`packages/shared/src/diet/nutrients.ts`) is the only order people see.** Macros in the order the app and Indian labels use; minerals and vitamins as the Dietary Reference Intakes group them: major minerals before trace ones, vitamins A to K, B1 to B12, choline with the vitamins. A nutrient in no group fails the type check.
- **`NUTRIENTS` keeps the order of the columns.** It seeds the database's `nutrients` table and orders agents' output, where only the key matters.
- A plan's three days fold the same way. Energy, protein, carbohydrate and fat in a strip are `MacroStrip`; a quick add's cells are the form's.

## Consequences
- A new nutrient is added at the end of `NUTRIENTS` and to a group; a change of look is made in one file; every screen follows.
- Exported files keep their columns, and the target calculator's workings the order of the calculation.
