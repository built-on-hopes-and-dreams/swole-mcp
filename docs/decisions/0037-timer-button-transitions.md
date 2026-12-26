# 0037 — The header timer's transitions

**Date:** 2026-12-17 · **Status:** accepted · **Builds on:** 0009, 0032

## Context
The user: "there is a definite glitch between the transitions of the timer button. especially when
the size changes etc, make it predictable and elegant instead of glitchy". Two causes:
- The button's width followed its text ("Timer", "Rest 1:30", "9:59" → "10:00", "Done"), so it
  jumped from one size to the next in one frame, and the header row jumped with it.
- `ProgressFrame` drew its ring from `onLayout` and a React state update, a frame or more after
  the box had moved, so for a moment the ring and the box disagreed. Its dash pattern was the
  outline's length, which also changed only after that render.

## Decision
- **Width follows shape, not text.** The text's shape is every digit as 0 (`shapeOf`); figures are
  tabular, so the shape is exactly as wide as the text. A hidden copy of the content renders the
  shape and measures it (rounded up to a whole pixel); the width changes only when the shape does,
  never on a tick.
- **One width driver, on the UI thread.** A new shape eases the width there (`motion.base`, ease-out
  cubic) from wherever the box is, also mid-way through a move: the whole step is one UI-thread
  worklet, so it starts from the width of that very frame. The first width is set as is, and so is
  every width with reduced motion.
- **The ring follows the same value in the same frame.** `ProgressFrame` takes an optional `width`
  shared value; it sizes the frame and works out the outline (path and length) in a worklet from
  it. Without `width` it uses its own layout, still in a worklet, with no React render. The dash
  pattern is constant and only the offset moves, so a growing outline never re-patterns. The path
  and the dash are separate animated props, so the path goes to native only when the size changes,
  not on every frame of progress. An empty ring draws nothing (no round-cap dot).
- **The content keeps its natural width.** It sits centred in a row and does not shrink, so while
  the box is narrower the box clips it evenly on both sides; it is never squeezed or ellipsised.
- **State changes fade the content in.** Idle, running, stopped and done are each their own view,
  which fades in (`motion.base`) from its first frame, so the new text never shows at full strength
  before the fade starts. The state the screen opens on appears at once.
- **Ring colour** still changes at once with the state, while the content fades in; a new
  countdown's ring is filling up from empty at that moment (below), so the change reads with it.
- **Countdowns empty.** The user: "the countdown timer everywhere should be fill then empty instead
  of the current empty to fill". Every countdown shows what is left:
  - the header ring and the live timer's ring (`useTimerRing`): a new or replaced countdown, and
    +/- seconds, ease from what the ring shows to the new reading over `motion.slow` (450 ms), so a
    new countdown fills up and then empties; at zero a faint full ring in the finished colour marks
    it done;
  - the rest bar under a set already emptied;
  - the workout notification's progress bar (native change in `modules/workout-session`);
  - the hold-to-confirm pill (`HoldRing`), which counts its seconds down, now empties too.
  A stopwatch still fills once a minute: it has no end to empty to.

Update (2026-12-26): the rest bar under a set was removed at the user's request; a running rest under a
set shows its countdown only.
