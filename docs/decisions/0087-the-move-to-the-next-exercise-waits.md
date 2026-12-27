# 0087 — The move to the next exercise waits, it doesn't give up

**Date:** 2026-12-27 · **Status:** accepted · **Changes:** the auto-advance rules in `features/workout.md`

## Context
Ticking an exercise's last set closes its card and opens the next after 650 ms. Any touch in that time cancelled the move for good, and so did the
keypad being open when it was due. The rule kept things still under a finger, but a scroll or a stray thumb right after the tick is what people do
between sets, and the finished card then stayed open with nothing to say why ("why was the complete set, close card and open next card not working").

## Decision
- What used to cancel now puts it off: a finger, a scroll and its glide, either keyboard, an open sheet or menu, a row held to swipe or move. The move
  happens once all of that is over and the screen has been left alone for the same 650 ms.
- Only the user's own choice changes it: un-ticking or opening the finished card again keeps it open; opening another card, or going to a
  field or ticking a set there, closes the finished one and moves nothing else.
- Two exercises finished in one pause both close.
- What is open is read from where it is already kept (`ui/backdrop/layers`, the keypad); a held row says so itself (`ui/heldRow`), because its gesture
  takes the touch away from the page.

## Checked
`autoAdvance.test.ts` for the rules, `scripts/device/advance.mjs` with real touches on the phone.
