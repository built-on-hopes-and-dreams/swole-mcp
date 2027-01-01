# 0118 — A large language model prepares search ahead of time; the phone only matches

**Date:** 2027-01-01 · **Status:** proposed (branch claude/exercise-search) · Supersedes layers 1 to 3 of search in ADR 0027, and the order of matches and the blend in ADR 0053

## Problem
"incline dumbbell press" listed 429 exercises, the one of that name not first. Three parts of ADR 0027 did it, since it was built: the meaning model listed every exercise it found a little alike (855 of 868 for that search), the 409 MB language model on the phone suggested Lower back and Barbell and moved the list with them, and hand-written word lists filled the gap until either had downloaded. Food search had the same long tail from its letter trigrams.

## Decision
- **The understanding is done once, by a large language model, before release.** For every exercise it writes what people type for it (short forms, other names, what it is for) and how common it is, the words for each muscle, gear, type and movement with what a lifter expects to see first for each ("chest" opens with bench presses), and the words that add nothing ("best … exercises"): `features/exercises/catalog-searches.json`. For foods the same, for the ones people eat (6,089 of 25,783, picked by the model): `features/diet/food-searches.json`. Both are in the app, so search needs no download, no connection and no server.
- **The phone compares letters, and its code knows no words** (`packages/shared/src/text-match.ts`): a text is its two- and three-letter pieces, each word with its edges, so slips, word order and a half-typed word still share most of them.
- **Just what was typed comes first**, then by likeness (exercises also by how common they are), what you do, log or made ahead. A search for a muscle, gear, a type or a movement lists what is that and what has the word in its name, what you do first, then the model's own order. Listed: what has all of what was typed, and what is nearly as alike as the first. A broad word like "legs" therefore still lists all that fits, best first.
- **The weights are fitted, never set by hand**: on labelled searches (`data/exercises/searches/fit.json`, `data/foods/golden.json`). How little alike a find can be comes from made-up slips in the names; how far down a food list reaches is the exercises' weight, since the food set only says what comes first.
- **Words that stand for each other are learned** from the pairs of searches written for the same exercise ("db" and "dumbbell"). An exercise you made goes by its name and by that name with those words, so it gets the same help with nobody writing anything.
- **A new or renamed catalogue exercise or common food needs its searches written before it can ship**: `catalog:check` and `foods:check` fail until `catalog:searches -- todo`/`add` and `foods:searches -- todo`/`add` have been run.
- **Filters offered under the box are read off what was found** (gear and muscles only some of it has), never guessed from the words.
- **The phone's own models leave exercise search.** The assistant still fills in a new exercise and reads a described meal; the meaning model helps both, finds your own foods by meaning when no name has the words, and downloads only with the assistant.

## Why not the others
Right first, and in the first three, of 120 exercise searches kept aside:

| | first | top 3 |
| --- | --- | --- |
| Hand-written words (until now, nothing downloaded) | 54 | 72 |
| With the meaning model (until now) | 71 | 83 |
| The best embedding model that runs on a phone (575 MB) | 73 | 90 |
| The best phone language model of four, choosing from 15 (1.2 GB, a second an answer) | 64 | 82 |
| Searches written ahead by a large model | 111 | 116 |

Foods, of another 120: 86 and 94 before, 116 and 119 now. A large model asked on every search could read a whole new sentence ("something for my chest without a bar"), which this can't, but needs a connection, a key and money for each search.

## Kept honest by
`data/exercises/searches/test.json` and `data/foods/searches-test.json`, which the fitting never reads; `npm run catalog:searches -- add` and `npm run foods:searches -- add` print how both sets do. The same kind of model wrote those searches and the data, so the exercises were also measured on 758 searches written by two other models (Qwen3 4B, Llama 3.2 3B): right first 408 before, 550 now.
