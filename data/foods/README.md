# Food data

Everything the food catalogue is built from (lifestyle 2.5; ADR 0053). `npm run foods:build` turns it
into the server seed (`supabase/seeds/20_foods_v<N>.sql`) and the food pack the app bundles
(`apps/mobile/assets/foods/food-pack.db`); `npm run foods:check` fails when they are stale;
`npm run foods:accept` runs the acceptance scripts.

| Path | What | Licence of the values |
|---|---|---|
| `source/foods.ndjson.gz`, `source/foods-manifest.json` | 26,979 rows of seven open tables, per 100 g, 41 nutrient keys (swole-gpt's pinned extract). AFCD's 1,588 rows are not carried (share-alike, O-2). | USDA FoodData Central CC0 1.0; Health Canada CNF 2026 OGL–Canada; CoFID 2021 OGL v3.0; BLS 4.0 CC BY 4.0; Swiss FCD 7.1 FSVO terms (commercial use to be confirmed with FSVO before release) |
| `research/` | The pinned, checksummed extract pipeline that made `source/` (download, extract, nutrient dictionary, reports). | — |
| `indian/ingredients.ts` | The open-table row each Indian ingredient is, and four derived staples (stated steps). | as the rows |
| `indian/dishes.ts` | 375 Indian dishes (325 home, including fasting foods and fruit; 50 restaurant with full/half plates) as recipes by weight, with aliases and household portions. | Swole recipes; values computed from the rows above |
| `supplements.ts` | 13 generic supplements in common label strengths. | label conventions |
| `measures.ts` | Our measures table (sizes with sources) and the rules attaching measures by category to rows without USDA measures. | — |
| `aliases.ts` | Hindi and Hinglish names of common ingredients. | — |
| `golden.json` | The food golden set: 392 queries with the foods a good search shows in its top 3. | — |
| `catalog-lock.json`, `retired.json`, `replacements.json` | Revision of every food and the release that last changed it; tombstones and their replacements. | generated / ours |

## Nutritionist review list (owner's to arrange, O-1): not done

Nothing in the Indian set has been reviewed by a nutritionist yet. The review covers:
- every recipe in `indian/dishes.ts` (ingredients and weights per pot, cooked weights where cooking loses water) and every portion weight;
- the derived staples in `indian/ingredients.ts`: water chestnut flour (fresh row dried to 10 g water / 100 g), khoa (milk powder 70 + water 30), poha (raw rice values), idli/dosa batter (rice 3 : urad 1 with water; fermentation not modelled); jaggery takes brown sugar's values;
- the measure sizes marked `review` in `measures.ts` (katori 150 mL, bowl 250 mL, glass 250 mL, ladle 60 mL, scoop 30 g);
- the supplement strengths in `supplements.ts`.

**Comparison with CoFID** (`npm run foods:accept`): 11 of 50 dishes are within ±15 % of CoFID's published values on both energy and protein. CoFID's South Asian dishes are UK recipes, mostly thicker and with more fat than ours (dals and dry vegetables are 20–60 % lower in energy here), so this is a pointer for the review, not D-3's validation, which asks for analysed values (IFCT 2017) and waits on the licence ask.

**Licence asks (O-1), not done:** IFCT 2017 from ICMR-NIN, and the Indian Nutrient Databank (INDB 2024) authors. If IFCT is licensed, its raw ingredient values replace the open-table rows in `indian/ingredients.ts` and the pack is served under its terms.
