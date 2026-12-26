# 0082 — A set's row is one raised pill of drawn glass

**Date:** 2026-12-26 · **Status:** accepted · **Changes:** 0042 and 0045 (the done row's gradient and the green outline)

## Context
"the check box and border radius is not aligned" and "can u have those set rows as glass/elevated nice looking things" (the user, with a done set's round row ending in a square check, a swiped
row cut square at the card's edge, and the green gradient showing bands).

## Decision
- **`glassRow` in `ui/energy`**: `raised` with the theme's glass light from the top, a hairline rim and a small shadow. Drawn, never a live blur: a workout has dozens of rows that scroll and slide,
  and a blur per row is a render target per row.
- **One shape.** The row is `CELL_H` plus a rim of 4 px all round; its cells are pills and its check a circle (`Checkbox round`), concentric with the row's end. A set's note lies in the same glass, as plain text; its box is in the set's sheet, where it is written.
- **States**: to do, the cells are wells in `surface`; being typed in, the cell has the accent outline; done, the wells close and the glass turns green from the top (`doneTint`), with a solid check; swiped,
  the row is cut to its own rounded place over the delete button of the same shape (`SwipeToDelete radius`).
- The card is never outlined, also when all its sets are done; its count and rows say so.
- A test holds each theme to 4.5:1 for the numbers and 3:1 for a set's own colour on the green (`theme/glassRow.render.test.tsx`).
