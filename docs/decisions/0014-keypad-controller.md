# 0014 — One keypad controller owns the active field and every field's text

**Date:** 2026-12-13 · **Status:** accepted; refined by 0015 (pad state, spotlight and field ending also owned by the controller) · Supersedes the field state and key routing of 0011; changes 0013's pause behaviour

## Context
On the emulator: tap field A, type 50, tap field B (B highlighted), press 6, and the 6 went into A. Typing also lagged. Causes in the old design:
- Each key's gesture worklet captured the `press` callback of the field that was active when the pad last rendered. After a focus change the pad had to re-render and the gestures re-configure before keys reached the new field.
- The active field was React state in the pad host, set from native `onFocus`. Its context value was a new object every render and every set field consumed it, so each focus change re-rendered every field on the screen.
- The typing buffer applied itself after a 500 ms pause, re-rendering the whole workout screen mid-typing.

## Decision
- `ui/keypad/controller.ts` (plain TypeScript, unit-tested) is the single source of truth: which field is active, and each field's text and selection.
- Tapping a field calls `keypad.activate(id)` synchronously, before native focus moves. Native focus events only confirm it; a late blur from the previous field can't close the pad.
- Keys carry no field. Every key sends its key to one app-lifetime function, `keypad.press`, which edits whatever field is active when the key arrives. `extra` and the step keys resolve against that field at press time. Key gestures never change.
- Each field subscribes to its own snapshot (`useSyncExternalStore`): a key re-renders exactly one cell. A focus change re-renders the two cells involved and the pad. Scroll views only see pad open/close.
- Selection: the controller selects all on activate and ignores native selection reports that may describe an older text (until native reports what we set, or 250 ms pass), so fast typing never jumps the caret.
- Next/previous follow an explicit `order` (exercise, set, column) and skip done sets.
- Persistence is off the key path: keys go to the store's typing buffer (0013). A pause writes the buffered result to disk only. The buffer is applied to the screen when the pad closes, and before every other store action (tick, delete, finish, sheets) and on backgrounding.
- `npm run dev:prod` serves production JavaScript to the dev build, to judge speed without the debug runtime.

## Consequences
- Render tests run the real `NumberCell` in Node with native modules stubbed (`apps/mobile/test/stubs`); they replay the emulator sequence and assert render counts per key.
- Totals update when the pad closes or a set is ticked, not while typing.
