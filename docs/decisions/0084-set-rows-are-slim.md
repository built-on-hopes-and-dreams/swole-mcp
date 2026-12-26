# 0084 — Set rows are slim, and their touch areas are not

**Date:** 2026-12-26 · **Status:** accepted · **Changes:** 0082 (the row's measures; its look stays)

## Context
"it looks too bulky. is it possible to make the set rows more compact in height while keeping the design approach" (the user, of rows 44 high, 8 apart).

## Decision
- A well and the round check are `WELL_H` (28), in a rim of 3: the row is 34, rows are 6 apart, so a set takes 40 instead of 52. Glass, green, pill ends and the concentric check are as in 0082.
- The number and the rest under it are two lines, so they have the row's whole height, not a well's.
- What is seen is smaller than a finger, so what is touched reaches half-way to the next row and the next cell: 40 high, with nothing dead between rows.
- Cells outside set rows keep `CELL_H` (36).
- `test/text-fit` knows the new heights, so text in them must still cap its growth.
