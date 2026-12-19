# 0052 — Lifestyle units, and where the lifestyle build departs from lifestyle.md

**Date:** 2026-12-19 · **Status:** accepted (branch claude/relational-schema, phase 2 stage P2-A) · **Builds on:** 0047, 0048, 0051 · **Product contract:** relational/lifestyle.md Part 1 and Part 2, storage replaced by the phase 1 schema

## Decision: units
- Every stored and transmitted quantity is SI, as for training: body mass kg, lengths m, durations s, water m³ (commands take `volumeM3`, or glasses/bottles of the user's sizes).
- **Energy is joules** everywhere (`energy_j`), never kcal. 1 kcal = 4184 J (`KCAL`, thermochemical calorie). The app and agents convert for display; MCP instructions say so.
- **Nutrient masses keep their keyed unit** (`protein_g`, `iron_mg`, `folate_ug`): the unit is in the key, one column per nutrient (`NUTRIENTS`, packages/shared/src/diet/nutrients.ts), generated into `food_revisions` and `food_entry_quick_values` by `npm run db:checks`. Converting them to kg would make every label read 1e-6 and lose nothing in exchange.
- A food's values are per its basis: 100 g, 100 ml or 1 unit (a tablet). An entry eats `amount` of that basis unit; one formula (value × amount ÷ basis amount) everywhere, and a missing value stays unknown ("at least" totals).

## Departures from lifestyle.md (each with its reason)
1. **No `food_families` table.** A family is a key on catalogue foods (`family_id` `fam-<hash of the normalised name>`, `family_main`); the family's name is its main food's. A table would hold nothing but the key.
2. **Omega-3 and omega-6 as totals** (`omega3_g`, `omega6_g`), not ALA and EPA+DHA: the open tables publish totals.
3. **`nutrient_references` carries `kind` (rda/ai/ear) and `source`** (document, table, page), so each value cites where it came from.
4. **`pg_trgm` lives in schema `extensions`** and every call is qualified: the API role runs with an empty `search_path`.
5. **Family order** (India): the Indian set and supplements first, then CoFID, USDA SR, USDA Foundation, CNF, BLS, Swiss; AFCD dropped (O-2).
6. **Default meal slots are made lazily** with derived ids (uuidv5(owner, 'meal_slot', name)) the first time a day needs them, not at signup, so two phones agree without a seed write.
7. **Indian dishes are computed from cooked staple rows** (boiled pulses, cooked rice, breads as the tables measured them): the pot weighs the sum of its parts, and only doughs and batters that lose water carry a cooked weight. Retention factors are not applied on top of cooked rows (they already show the losses). 375 dishes are written (325 home including fruit, 50 restaurant), more than the 350 asked.
8. **Server tables are `foods`, `food_revisions`, `recipe_ingredients`, `food_portions`, `food_aliases`** (lifestyle.md named `food_measures`): portions are per food, the measure vocabulary is the `household_measures` lookup, and measure sizes with their sources are in data/foods/measures.ts.
9. **find_foods matches words (ILIKE on every word) and trigrams** on names and aliases, one food per family; the full-text index on revision names is kept for the review queries.
10. **Food reports go through `POST /v1/foods/reports`** and the security-definer `app.report_food`, so the server-owned table stays insert-only for users.
11. **Not built in P2-A because the sources were out of reach**: food vectors (the MiniLM model download is refused from the build machine; `food_search_vectors` is empty and search is layer 1 only), caffeine from USDA's raw tables (same), the US DRI and EU DRV reference sets and ICMR under-18 values (left empty, "not entered"). Never typed from memory.
