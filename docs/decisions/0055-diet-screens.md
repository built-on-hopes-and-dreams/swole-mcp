# 0055 — The diet screens on the phone, and where they depart from lifestyle.md

**Date:** 2026-12-20 · **Status:** accepted (branch claude/relational-schema, phase 2 stage P2-B) · **Builds on:** 0003, 0030, 0032, 0033, 0044, 0046, 0048, 0052, 0053 · **Product contract:** relational/lifestyle.md Part 1 D-1…D-13, X-1, X-2, X-6; 2.10 Screens · **Revised:** 2026-12-22 (phase 2 review fixes: barcode products open the food editor to check, the calculator waits for the user's activity step, the Sleep and Body cards open their screens; those departures are gone)

**Departure 7 (typed times): superseded by 0063.**

## Decision
- **Screens read shared commands, never their own rules.** The Lifestyle tab and the Food day draw `get_day`, `get_nutrition_plan`, `get_nutrition_summary`, `calculate_targets` and `list_body`/`list_sleep` through `useQuery` (data/query.ts), live on the tables each read; every change is a command (`engine.run`/`runAll`). Log food's lists are SQL over the mirror and `cat` (features/diet/lists.ts), its search is the food pack's (ADR 0053) through `findFoods` with the locale region's source order (2.14).
- **Undo for every destructive or bulk action** (principle 10): delete, move, copy (entry, meal, day), save meal, apply to past, the tray and Describe's Add all run through `undoable`/`undoableAll` (features/diet/actions.ts) and show the snackbar; Undo is the generic `undo_change` of the change's group.
- **Live everywhere** (X-5): entry rows are `AgentRow`s, the Food card a `LiveRow` over the day's entries, editors (food, saved meal, stack, entry) use `useLiveDraft` with `ChangedElsewhere` and `AgentEditScope`, lists show `AgentAdding`.

## Departures (each with its reason)
1. **The portion sheet, quick add and the entry editor are drawer routes** (`DRAWER_SCREEN`: diet/portion, diet/quick, diet/entry), not dialog sheets: dialog sheets render above the user scope and the keypad host (app/_layout), so a keypad field or a command can't live in one. Dialog sheets (calendar, entry and meal menus, stacks, Nutrients, Report a value) take the engine as a prop; the calendar sheet that read the scope inside the sheet was fixed.
2. **Everything Log food adds goes through the tray.** A row's + puts the food in at the portion it was last logged with (else its usual portion, ADR 0121, else its basis amount), and its button ("Log to Breakfast", ADR 0104) logs it: a repeat food in two taps (D-1). The tray runs one `log_food` per way of finding (search, recent, barcode) so each entry keeps its origin, all in one group: one Undo. Saved meals, stacks and "yesterday's same meal" (`copy_meal`) log in one tap.
3. **Stacks that log themselves** (D-11) are logged by the phone at their own time, the first time the Lifestyle tab or the background task runs once it has come (`autoLogStacks`, at the stack's time; a tap logs at the tap's); a phone-only marker (engine drafts, kind `auto-stack`) per stack and day keeps a deleted entry deleted on that phone. A second phone without the marker may add it again (the entry ids are the same, so never twice at once).
4. **The label module returns lines with their boxes** (modules/label-text, ML Kit bundled model, Kotlin and Swift); `labelRows` puts cells read column by column back into rows for the shared `parseLabel`. The photo is deleted once read.
5. **Describe's matches and amounts:** superseded by 0121: read by a small network in the app, on every phone, with each food's own usual portion.
6. **The nearest meal slot is one shared rule** (`nearestSlot`, used by `slotFor` and the phone).
7. **Times are typed as HH:MM fields** (entry time, stack time, meal slot times): the kit has no clock picker, and a wheel for durations isn't one.
8. **Editing a proposed plan** saves a new plan and deletes the proposal (`delete_nutrition_plan`) as one change; a plan the user saves past the guardrail is saved as proposed and asked about at once (Confirm plan / Not now).
9. **"Update targets to match"** (D-7) fills training and rest energy with the estimate plus the plan's daily energy change; the user saves it. Nothing changes by itself.

## Not measured here
D-1's timing (2 taps and 3 s; 15 s), D-4's 5 s and 90 % on 100 Indian labels, need the owner's phone and the written test sets; the label module needs a native build. D-5's 80 % on 100 descriptions is measured in ADR 0121.
