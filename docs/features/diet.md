# Diet (food, water, targets)

**Status:** in progress (P2-B screens done; reminders, background stacks and dashboard marks are P2-D)
**Owner area:** mobile, shared

## What
Log food fast (search in English, Indian names and Hinglish, recents, frequent per meal, saved meals, stacks, quick add, Describe in words, barcode and label scan), see the day against targets with every nutrient, set targets with the calculator, log water, mark fasting days, and undo anything.

## Where
- mobile routes `apps/mobile/src/app/(app)/(main)/diet/`: `day` (Food day), `log` (Log food), `portion`, `quick`, `entry` (drawers), `food` (food/recipe/supplement editor), `meals`/`meal`, `stacks`/`stack`, `targets`, `describe`, `scan`, `trends` (weeks of food and nutrients), `steps` (weeks of steps), `step-target`, `cups` (drawers), `meal-slots` (meals and their reminders); diet type and references stand on `targets` (ADR 0109); the tab `(tabs)/lifestyle.tsx`.
- mobile features `apps/mobile/src/features/diet/`: `hooks.ts` (reads), `actions.ts` (Undo), `lists.ts`, `search.ts`, `tray.ts`/`TrayBar.tsx`, `entryActions.ts`, `menus.tsx`, `DayParts.tsx`, `FoodCard.tsx`, `ProposedPlans.tsx`, `autoStacks.ts`, `describe.ts`, `openFoodFacts.ts`, `labelRows.ts`, `foodDraft.ts`, `ReportSheet.tsx`, `NutrientGroups.tsx` (every list of nutrients), `FoodTrends.tsx`/`useFoodWeeks.ts`, `useFoodMeaning.ts` (meaning search); `data/foodSearch.ts` and `data/foodMeaning.ts` (the pack's search, by words and by meaning).
- native `apps/mobile/modules/label-text` (ML Kit text recognition, bundled model).
- shared: `commands/diet.ts`, `diet/*` (targets, totals, search, label parser), `assistant.ts` (Describe job).

## Decisions
- ADR 0052 (units, energy in J), 0053 (food pack), 0055 (the screens and their departures), 0093 (trends live here, not in Progress), 0094 (one component for nutrients, in groups that fold), 0104 (the tray is a solid dock of one height).

## Gotchas
- Dialog sheets render outside the user scope and the keypad: pass the engine in; use a drawer route for keypad fields.
- Food amounts are in the food's basis unit; the keypad's SI for grams is grams, for ml it is m³ (`basisToSI`).
- `nearestSlot` is the one rule for which meal a time falls in.
- Search matches what is typed to names, other names and the searches a large language model wrote for the foods people eat (`features/diet/food-searches.json`, `npm run foods:searches`, ADR 0118): just that first, then what you log, then the closest. When no food has all of what was typed, foods close in meaning follow: the user's own (embedded on the phone as they are saved, phone-only `food_vectors`, while the assistant's models are on it), and the catalogue's once the pack has vectors (ADR 0053 Open). Log food, the pickers and Describe share it.
