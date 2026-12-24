# 0070 — Supersets are one card whose sets stand in the order they are done

**Date:** 2026-12-24 · **Status:** accepted · **Builds on:** 0023, 0034, 0039, 0045, 0046

## Context
"A superset feature, where I can add exercises to a superset, multiple exercises, and reorder sets in it, and use proper icons or color codes."

## Decision
- `superset_id` on the exercise and `superset_position` on its sets (the turn). Members are neighbours in the plan; at most 6. `blocksOf`
  (`packages/shared/src/supersets.ts`) is the only reading of it: cards, auto-advance, the notification's "Next", templates, agents and friends' feeds.
- **One card, straight down.** Its sets are listed in the order they are done; where the next set is another exercise's, a slim line names it.
  Each exercise has a letter on its own colour and its sets a rail of that colour: letters for those who can't tell the colours apart.
- **Order:** round by round by default; any order by dragging grips on the order sheet. An exercise's own sets always keep their numbers' order.
- **Rest is after a round.** Making a superset moves the rests to round ends; splitting it gives every set its rest back. A removed exercise or set
  leaves the round's rest behind on what is now last.
- Joining keeps the order that is there; a new exercise takes its turn in each round.
- What a superset card has no room for (an exercise's note, units, rule, replace, remove) is one tap on its name.
- To make room for the superset button, **Replace and Remove moved into the card's ⋯ menu**, in words. They are the rarest of its actions.

## Consequences
- Cards are keyed and opened by exercise ids: a superset is open while any of its exercises is, so making one never closes what is open.
- Only the superset's own exercises redraw its card (0046).
