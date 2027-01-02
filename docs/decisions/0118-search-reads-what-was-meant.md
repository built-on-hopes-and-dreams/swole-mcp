# 0118 — Search reads what was meant, with a small network of our own

**Date:** 2027-01-02 · **Status:** proposed (branch claude/hip-flexors-neck) · Supersedes layers 1 to 3 of search in ADR 0027, and the order of matches and the blend in ADR 0053

## Problem
"incline dumbbell press" listed 429 exercises, the one of that name not first. The meaning model listed every exercise it found a little alike, the 409 MB language model on the phone suggested filters that moved the list, and hand-written word lists filled the gap until either had downloaded. A first answer (searches written ahead by a large model, matched by letters) fixed names and slips, but not sentences: "upper chest but not a press" is no name of anything.

## Decision
Three things decide a search for exercises, in the library and while logging, and for foods.

1. **Letters** (`packages/shared/src/text-match.ts`). A text is its two- and three-letter pieces, each word with its edges, compared with every name, and with the other names a large language model wrote for every exercise and for the 6,089 foods people eat. Slips, word order and half-typed words still share most pieces.
2. **Meaning** (`search-reader.ts`). A small recurrent network reads what was typed and says which traits are wanted, which are to be left out, which words say so, and whether it is a name at all. The traits are the library's own columns (muscle, gear, type, movement) and about 70 more for each library ("easy on the knees", "needs a partner", "high in protein"), and a large language model judged every exercise and food on each of them. What you made yourself gets its traits from its name, read by the same network.
3. **A rank** (`search-rank.ts`) that goes by letters for a name, by traits for anything else, and slides between the two.

**No word is in the code.** No synonyms, no "not" words, no phrase cases: `not`, `without`, `bina`, `nahi` are learned from examples like everything else.

**Everything is learned or fitted from data a large language model wrote** (`data/search/`): examples of searches with what they want and leave out, ways to say each trait, broad asks, asks for nothing in particular, words that are no business of a gym or a kitchen. `scripts/search/train.py` trains a larger network and then the app's, which learns from both the examples and the larger one. `npm run search:fit` fits the numbers of the rank on other searches. Both leave out every search that the results are measured on, should anyone have written the same one twice, and a test checks it. (A plain name like "goblet squat" is also one of the library's own names, which the network does read.)

**It is in the app.** About 390 KB for exercises and 370 KB for foods, in plain JavaScript: nothing to download, the same offline, and it goes out as an in-app update.

**A new catalogue exercise or common food can't ship without its words and traits** (`catalog:check`, `foods:check`).

## Why not embeddings
They were tried in every way we had. On 120 searches by intent, written by another model and read by nobody while this was built (their totals were looked at after each change), right first and in the first three:

| | first | top 3 | of the first five, breaks the ask |
| --- | --- | --- | --- |
| Build 14, before its model has downloaded | 27 | 37 | 12 % |
| Build 14 with its meaning model | 50 | 72 | 21 % |
| The best blend of embeddings with the written searches | 49 | 72 | |
| This | 98 | 113 | 3 % |

An embedding puts "not a press" next to presses: closeness has no "not". It also can't say where a list ends, so it listed 567 exercises for the middle search.

A second set was measured once, when everything was done. It is the number to believe:

| 100 exercise searches, 70 food searches | first | top 3 |
| --- | --- | --- |
| Exercises, build 14 with its model | 49 | 64 |
| Exercises, this | 85 | 90 |
| Foods, build 14 | 9 | 29 |
| Foods, this | 34 | 44 |

Leaving something out, on those: 23 of 25 exercise searches right first, 11 of 18 food searches. Plain names and typos: 112 of 120 exercises (build 14 with its model 73) and 115 of 120 foods.

Weak spots that were seen: food asked for by what it does or when it is eaten ("before bed") is right first in fewer than half; a gear and a muscle in two short words ("db chest", "bb back") is read as the start of a name and lists few.

## What stays set by hand, and why
- **Just its name comes first**, then what you do, log or made. A promise of the app, not a guess at what is likely.
- **What you made or do counts as common.** Nobody else can judge it.
- **A list of foods ends at 40**, and 100 foods by letters and 60 by meaning are compared: so that a letter typed stays fast.
- **A trait read below 0.05 counts as not read, and one of your own foods has a trait from 0.5 up**: the network's own "no" and "more likely than not".
- **How far a muscle counts by its place among an exercise's muscles (.65) and how commonly a thing is done counts squared**: each the best of a few that were tried on the fitting searches.
- **A day of several muscles** ("chest and triceps") takes each muscle read as more likely wanted than not by itself, and puts what is best for each side by side.
- **How fast what you logged long ago fades, and which region's foods come first among equals**: choices about the app, with too little data to fit them.
- **The muscle filter takes an exercise from a fifth of its work up**, and the suggestions for a running workout: neither is search.
- **The size of the network and how long it is trained**: picked by how fast a cheap phone runs it.
- What the large language model wrote can be wrong. It is data, in the repository, and can be corrected there.

## Left unused
`food_vectors` on the phone and `food_search_vectors` in the pack (never filled). The meaning model still helps to fill in a new exercise, with the assistant.
