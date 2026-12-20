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
| `measures.ts` | Our measures table (sizes with sources) and the rules attaching measures by category to rows without USDA measures; densities from FSANZ's specific gravities table. | — |
| `cooking.ts` | What cooking does to the raw ingredients of the Indian set: USDA retention factors (Release 6, 2007) by cooking method, Bognár (2002) weight yields, milk heating times, dishes eaten uncooked. | USDA: public domain; Bognár: cited |
| `vectors.json` (made by `npm run foods:embed`, absent until then) | Meaning vectors of every live food (MiniLM, the phone's model), with their text hashes. | ours |
| `aliases.ts` | Hindi and Hinglish names of common ingredients. | — |
| `golden.json` | The food golden set: 392 queries with the foods a good search shows in its top 3. | — |
| `catalog-lock.json`, `retired.json`, `replacements.json` | Revision of every food and the release that last changed it; tombstones and their replacements. | generated / ours |

## Nutritionist review list (owner's to arrange, O-1): not done

Nothing in the Indian set has been reviewed by a nutritionist yet. The review covers:
- every recipe in `indian/dishes.ts` (ingredients and weights per pot, cooked weights where cooking loses water) and every portion weight;
- the derived staples in `indian/ingredients.ts`: water chestnut flour (fresh row dried to 10 g water / 100 g), khoa (milk powder 70 + water 30), poha (raw rice values), idli/dosa batter (rice 3 : urad 1 with water; fermentation not modelled); jaggery takes brown sugar's values;
- the measure sizes marked `review` in `measures.ts` (katori 150 mL, bowl 250 mL, glass 250 mL, ladle 60 mL, scoop 30 g) and the densities marked `densityReview` (ghee 0.92, brewed tea and coffee 1.00, soups and curries 1.00, jams, syrups, chutneys and pickles 1.1 g/mL: FSANZ lists none of these);
- which retention code and yield `cooking.ts` gives each raw ingredient as the dishes cook it, the sweets whose milk simmers 30 or 60 minutes, and the dishes listed as eaten uncooked;
- the supplement strengths in `supplements.ts`.

**Comparison with CoFID** (`npm run foods:accept`): 11 of 50 dishes are within ±15 % of CoFID's published values on both energy and protein, before and after the retention and yield work of Dec 20. Why ours are lower for dals and dry vegetables (checked part by part for each dish):
- The source rows are not the cause: the boiled pulse rows are the tables' own (pigeon peas 121, red lentils 113, mung 105, chickpeas 164 kcal/100 g).
- Fat: our pots carry household amounts (5 g ghee per 263 g of dal, 1.9 g fat/100 g; 10–12 g oil per 250–360 g of sabzi, 3–4 g fat/100 g). CoFID's "homemade" South Asian dishes are UK recipes calculated by its authors with far more fat: masoor dal 7.9, cauliflower bhaji 20.1, cabbage and pea bhaji 14.5 g fat/100 g. Fat alone explains most of the energy gap (each 5 g of fat per 100 g is about 45 kcal).
- Water: our dals add 60 g of water to 150 g of cooked pulse (76–80 % water); CoFID's are thicker (62–75 %).
- Vegetables: sabzis used boiled-and-drained vegetable rows (leached, water-logged). They now stew the raw rows at Bognár's stewed yields with USDA retention (cooking.ts); this moved energy between −6 and +9 points and protein by up to +20 points for the dishes it touches (e.g. gobi masala −75 → −73 %, patta gobi −21 → −12 %, aloo baingan protein −27 → −7 %), and left the count at 11.
Recipe fat and water were not changed: no published Indian standard recipe could be read to cite (the NIN Dietary Guidelines' annexure of cooked preparations was not readable through the fetch; INDB's recipes wait on its licence ask), and tuning to CoFID would copy UK recipes. This is a pointer for the nutritionist review, not D-3's validation, which asks for analysed values (IFCT 2017) and waits on the licence ask.

**Licence asks (O-1), not done:** IFCT 2017 from ICMR-NIN, and the Indian Nutrient Databank (INDB 2024) authors. If IFCT is licensed, its raw ingredient values replace the open-table rows in `indian/ingredients.ts` and the pack is served under its terms.
