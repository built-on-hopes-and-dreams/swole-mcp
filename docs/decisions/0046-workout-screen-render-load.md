# 0046 — Workout screen render load: clocks on their beat, the ring only while it moves

**Date:** 2026-12-18 · **Status:** accepted · **Builds on:** 0009, 0034, 0037, 0045

## Context
The user: "the screen hanged after using for sometime. same had happend in my phone build before
randomly … this needs to be fixed before it reaches real use". Logcat on the emulator showed no
ANR, crash or JS error, but the dev render log showed the workout screen's tree committing every
100–250 ms in bursts, renders of 672 ms and 1159 ms against about 20 ms at rest, and the main
thread skipping 34–139 frames. Reading the screen's code found steady work that never stops while
a workout is open:
- `useNow` polled every 250 ms in the header timer and each set's rest tag, so every one-second
  change of text cost four renders, and the session clock re-rendered the whole header (and the
  end sheet) every second.
- `useTimerRing` ran a frame callback on every frame for as long as the screen was mounted,
  stopwatch paused or timer idle included, and registered it again on the UI thread on every render
  (its callback was a new function each time).
- The ring's dash offset is an SVG prop, and Reanimated sends SVG props through a full React
  Native commit; it changed by a fraction of a pixel on every frame.
- The rest bar under a set animated `width`, a layout prop, so every frame of a rest went through
  a commit and a layout pass.
- Reanimated's default path on Fabric commits every animated style change to the shadow tree.
- `ReorderProvider` handed a new context object to every exercise card header on each render, so
  every set edit re-rendered every card header past the cards' `memo`.

## Decision
- **Clocks tick on their own beat.** `useNow(step, anchor)` schedules one timeout for the next
  turn of the clock it serves (`nextTick`: `anchor + k·step`), so a clock renders once per change
  of its text, on the second it changes, with no polling. `null` stops it; it stops in the
  background and catches up on return. The workout clock, header timer, rest tags and the docked
  bar use a 1 s step anchored to their own start or end; minute clocks keep `useNow(60_000)`.
- **Only the clock re-renders.** The session time is its own component (`SessionClock`) in the
  header and the end sheet, so their other parts render only when the workout changes.
- **The ring draws per frame only while it moves.** `useTimerRing` keeps one stable frame callback
  and turns it on only while a countdown runs or a stopwatch counts; otherwise it draws once on the
  UI thread and stops.
- **The dash moves in whole device pixels.** `ProgressFrame` rounds the filled length to the
  screen's pixel grid, so the SVG prop (and its commit) changes only when the drawn ring would.
- **The rest bar scales.** It is full width and scales on X from its left edge (`transformOrigin`),
  a transform, not a layout change.
- **Reanimated's synchronous UI props are on** (`reanimated.staticFeatureFlags` in
  `apps/mobile/package.json`: `ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS`,
  `IOS_SYNCHRONOUSLY_UPDATE_UI_PROPS`). Opacity, transforms and colours go straight to the native
  view instead of a shadow-tree commit; layout and SVG props still commit. It is a static flag, so
  it needs a native rebuild (`npm run android:local -- --clean`).
- **The reorder context is memoised** and changes only when what it holds does (in practice, when
  the list goes from one exercise to two or back).

## Consequences
- An open workout with nothing moving does no per-frame work; a ticking clock costs one small
  render a second.
- What made single renders take 0.7–1.2 s on the device is not proven from the code alone; the
  logs asked for around the freeze decide whether more is needed.
