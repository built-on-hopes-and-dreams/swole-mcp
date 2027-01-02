# 0121 — Describe reads what was said, and knows what one of each food weighs

**Date:** 2027-01-02 · **Status:** proposed (branch claude/hip-flexors-neck) · Supersedes departure 5 of ADR 0055 and the Describe job of ADR 0027

## Problem
"roti" became "1 g roti", 3 kcal, ready to be added. Two faults, one on top of the other:

1. The on-device assistant (a 0.5 B language model, 409 MB) had to give a unit for every food, so it made one up when nothing was said, and the app couldn't tell. Sometimes it gave no food at all, and the screen then showed nothing.
2. A food's first portion stood for "one of it". In the open food tables that is whatever they list first: "Cup (4.86 large eggs)" for an egg, "Cup slices" for an apple, and nothing for 2 in 5 of the common foods, so that two eggs could be 200 g. Log food's + and the portion sheet used the same one.

## Decision
- **A small network reads the sentence** (`packages/shared/src/diet/describe-reader.ts`; it shares `word-net.ts` with search, ADR 0118). Of each word it says whether it is a food, an amount, a measure, a size or something not eaten, and which food an amount goes with. What nobody said stays unsaid. It learned from 3,336 sentences a large language model wrote and marked (`data/search/describe/examples.txt`), with other foods, amounts and measures put in their places (`scripts/search/train_describe.py`). About 390 KB in the app: no download, offline, on every phone.
- **What one of a food is, is data** (`features/diet/servings.json`): for each of the 6,089 foods people eat, a large language model judged what one is called and weighs, a small and a large one, a katori full and a piece. Where the food table lists that portion, it is that portion. `portionsOf` and `usualPortion` (`features/diet/servings.ts`) are the one place that says so, for Describe, Log food's rows, the portion sheet and the editors.
- **Nothing is worked out twice or guessed in silence.** An amount nobody said is the usual one, and says "Usual amount". A measure the food doesn't list is worked out from its katori. Grams of something counted in tablets wait for the user.
- **Foods stand under the sentence while it is typed.** There is no button that can do nothing. What the user set on a card stays while the rest is typed.

## Measured
Sentences written by another model and kept out of training, with the foods that are right and the grams a dietitian would accept. One counts as right only when every food is there, no other, each in a right amount. Build 14 was measured in the app itself on the test phone, with its real assistant.

| | sentences right | foods right | nothing found at all | time |
| --- | --- | --- | --- | --- |
| Build 14, 160 sentences | 10 | 37 | 52 | 6 s each |
| This, the same 160 | 135 | 143 | | |
| This, 120 more, measured once at the end | 86 | 94 | | |

The 160 were read after the first training, to see what was missing; the 120 never were. Weakest on both: long dictated sentences and lists of many foods.

## What stays set by hand, and why
- What a cup, a katori or a pound holds, and that 1/2 is a half: definitions and arithmetic.
- A bare number from 20 on that would come to over a kilo is taken for grams, and waits for the user ("200 rice").
- No food gets two numbers, and an amount rarely crosses a comma: the one rule laid over what is read.
- The gap of 250 ms after a letter, and five foods to choose from: choices about the screen.
- What the large language model judged can be wrong. It is data, in the repository, and can be corrected there.

## Not changed
Food already logged. The assistant still fills in a new exercise.
