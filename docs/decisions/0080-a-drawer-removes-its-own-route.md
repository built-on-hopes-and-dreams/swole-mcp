# 0080 — A drawer removes its own route; Back is for the page in front

**Date:** 2026-12-26 · **Status:** accepted · **Changes:** 0039 (one motion for every sheet)

## Context
"after using app for sometime the app hanged in this screen" (the user, Library in build 12, everything drawn and nothing answering). The screenshot has a lime glow along the
bottom edge, over the tab bar: the shadow of a drawer that has slid below the screen and is still mounted.
A drawer listened to the phone's Back button for as long as it was mounted, also under a page opened from it (an exercise's stats, then "Open workout"). Its listener was newer than
the navigator's, so Back closed the hidden drawer, and `router.back()` at the end of its slide removed the page in front instead. What stayed was a see-through modal over the
whole app that took every touch and every Back.

## Decision
- **A drawer handles Back only while it is the page in front** (`useIsFocused`).
- **When it has slid away it removes its own route by key** (`POP` with its `source`), whatever is on top by then: a page can also open in the moment a drawer slides out.
- **Tested with the router's own rules**: `test/stubs/expo-router.tsx` has a stack whose moves are expo-router's `StackRouter`, and the Back button's order of listeners
  (`Drawer.render.test.tsx`). The phone check does it by hand (`scripts/device/back.mjs`).

## Consequences
A screen that closes itself after a delay or an animation must remove itself, never "whatever is on top".
