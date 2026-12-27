# 0087 — The move to the next exercise waits for the save, and never gives up

**Date:** 2026-12-27 · **Status:** accepted · **Changes:** the auto-advance rules in `features/workout.md`

## Context
Ticking an exercise's last set closes its card and opens the next after 650 ms. Since the workout moved onto the engine (a95d0ff, 2026-12-19) it never
did: a tick is saved a moment after the tap, and the card asked "is this exercise finished?" in the same call as the tap, so the answer was always no.
The unit tests passed because they ticked the workout themselves before asking; on the phone all eight ways of ticking that could be tried stayed put
("why was the complete set, close card and open next card not working"). Timed sets asked just as early.

A second weakness was found on the way: any touch in the 650 ms cancelled the move for good, and so did the keypad being open when it was due. A
scroll or a stray thumb right after the tick is what people do between sets.

## Decision
- `completeSet` and `logTime` resolve once the tick is saved and in the workout (false: refused, or done already). The move is asked for then.
- What used to cancel now puts it off: a finger, a scroll and its glide, either keyboard, an open sheet or menu, a row held to swipe or move. The move
  happens once all of that is over and the screen has been left alone for the same 650 ms.
- Only the user's own choice changes it: un-ticking or opening the finished card again keeps it open; opening another card, or going to a
  field or ticking a set there, closes the finished one and moves nothing else.
- Two exercises finished in one pause both close.
- What is open is read from where it is already kept (`ui/backdrop/layers`, the keypad); a held row says so itself (`ui/heldRow`), because its gesture
  takes the touch away from the page.

## Checked
`active.test.ts` for the save (on the real engine), `autoAdvance.test.ts` for the rules, `scripts/device/advance.mjs` with real touches on the phone.
