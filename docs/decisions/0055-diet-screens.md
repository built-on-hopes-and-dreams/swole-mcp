# 0055 — The diet screens on the phone, and where they depart from lifestyle.md

**Date:** 2026-12-20 · **Status:** accepted (branch claude/relational-schema, phase 2 stage P2-B) · **Builds on:** 0003, 0030, 0032, 0033, 0044, 0046, 0048, 0052, 0053 · **Product contract:** relational/lifestyle.md Part 1 D-1…D-13, X-1, X-2, X-6; 2.10 Screens

## Decision
- **Screens read shared commands, never their own rules.** The Lifestyle tab and the Food day draw `get_day`, `get_nutrition_plan`, `get_nutrition_summary`, `calculate_targets` and `list_body`/`list_sleep` through `useQuery` (data/query.ts), live on the tables each read; every change is a command (`engine.run`/`runAll`). Log food's lists are SQL over the mirror and `cat` (features/diet/lists.ts), its search is the food pack's (ADR 0053) through `findFoods` with the locale region's source order (2.14).
- **Undo for every destructive or bulk action** (principle 10): delete, move, copy (entry, meal, day), save meal, apply to past, the tray and Describe's Add all run through `undoable`/`undoableAll` (features/diet/actions.ts) and show the snackbar; Undo is the generic `undo_change` of the change's group.
- **Live everywhere** (X-5): entry rows are `AgentRow`s, the Food card a `LiveRow` over the day's entries, editors (food, saved meal, stack, entry) use `useLiveDraft` with `ChangedElsewhere` and `AgentEditScope`, lists show `AgentAdding`.

## Departures (each with its reason)
1. **The portion sheet, quick add and the entry editor are drawer routes** (`DRAWER_SCREEN`: diet/portion, diet/quick, diet/entry), not dialog sheets: dialog sheets render above the user scope and the keypad host (app/_layout), so a keypad field or a command can't live in one. Dialog sheets (calendar, entry and meal menus, stacks, Nutrients, Report a value) take the engine as a prop; the calendar sheet that read the scope inside the sheet was fixed.
2. **Everything Log food adds goes through the tray.** A row's + puts the food in at the portion it was last logged with (else its first portion, else its basis amount), and "Add N" logs it: a repeat food in two taps (D-1). The tray runs one `log_food` per way of finding (search, recent, barcode) so each entry keeps its origin, all in one group: one Undo. Saved meals, stacks and "yesterday's same meal" (`copy_meal`) log in one tap.
3. **Stacks that log themselves** (D-11) are logged by the phone the first time the Lifestyle tab shows today (`autoLogStacks`); a phone-only marker (engine drafts, kind `auto-stack`) per stack and day keeps a deleted entry deleted on that phone. A second phone without the marker may add it again (the entry ids are the same, so never twice at once). The background task (P2-D) calls the same function.
4. **A barcode Open Food Facts knows is saved at once** as the user's own food (`create_food`, source `off`, sourceRef the barcode) and opens the portion sheet, to meet D-4's 5 s; a product without energy, or unknown, goes to "Photograph the label". The User-Agent names the app and version.
5. **The label module returns lines with their boxes** (modules/label-text, ML Kit bundled model, Kotlin and Swift); `labelRows` puts cells read column by column back into rows for the shared `parseLabel`. The photo is deleted once read.
6. **Describe's amounts:** a measure the matched food has no portion for takes the food's first portion and the draft says "check the amount"; nothing is logged until Add all. Describe is offered only when `expo-device`'s total memory is at least `ASSISTANT_MIN_MEMORY_BYTES`; below it the screen says why.
7. **The nearest meal slot is one shared rule** (`nearestSlot`, used by `slotFor` and the phone).
8. **Times are typed as HH:MM fields** (entry time, stack time, meal slot times): the kit has no clock picker, and a wheel for durations isn't one.
9. **Editing a proposed plan** saves a new plan and deletes the proposal (`delete_nutrition_plan`); a plan the user saves past the guardrail is saved as proposed and asked about at once (Confirm plan / Not now).
10. **"Update targets to match"** (D-7) fills training and rest energy with the estimate plus the plan's daily energy change; the user saves it. Nothing changes by itself.
11. **The calculator starts at activity 1.55** (moderate) when the user has none stored; choosing "Use these numbers" stores the factor (lifestyle settings), which under-18 plans need.
12. **Sleep and Body cards show their data but open nothing yet:** the sleep and body screens are stage P2-C.

## Not measured here
D-1's timing (2 taps and 3 s; 15 s), D-4's 5 s and 90 % on 100 Indian labels, and D-5's 80 % on 100 descriptions need the owner's phone and the written test sets; the label module and the assistant need a native build.
