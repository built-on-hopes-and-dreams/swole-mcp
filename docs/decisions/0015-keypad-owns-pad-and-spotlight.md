# 0015 — The keypad controller also owns the pad, the spotlight and how a field ends

**Date:** 2026-12-13 · **Status:** partly superseded by 0016 (fields are native; the derived pad state, settle and spotlight stay) · Refines 0014 (same controller, more of the state moves into it)

## Context
On the emulator: tap field A, tap field B, tap A again, and the spotlight (the other rows fading back while typing) switched off. A and B were in the same set row. Each cell switched the spotlight itself: on in its focus effect, off in its blur effect. On the third tap React ran A's "on" before B's "off" (tree order), so B's "off" won. The pad's visibility had the same shape: React state set from an effect plus a timer in the host, and the scroll view's bottom spacer came one render after the activation, so the reveal that scrolls the field above the pad could be clamped. "Tap outside" depended on native blur events reaching the controller.

## Decision
- `ui/keypad/controller.ts` derives a `PadState` from the active field: `field`, `open`, `group` (the row in the spotlight) and the pad's keys. It is the only place any of them changes; components read it with `useSyncExternalStore` or a subscription.
  - The spotlight (`ui/focus/FocusDim`) copies `pad().group` into a shared value. Cells no longer touch it.
  - The pad host (`ui/keypad/Keypad`) only animates toward `pad().open`. The pad is always mounted.
  - `KeypadScrollView` gets `open` in the same render as the activation; its spacer is full height at once and shrinks with the pad's slide on close.
- After a field lets go, `open` and `group` stay for 60 ms (`PAD_SETTLE_MS`) so a native focus move (blur, then focus) doesn't blink them. Activating cancels the pending close.
- Every way a field ends goes through the controller: Done/back (`close`), tap outside (`tapAt`: BlurOutside passes the tap, the controller measures the field), locked (set ticked) or `hidden` (card collapsed) via `update`, gone (set deleted, screen left) via `unregister`, a reorder starting (`close`).
- Next/previous skip locked and hidden fields. Previous on the first field stays; next on the last closes.
- Every input is idempotent: activating the active field, deactivating a field that isn't active, unregistering twice change nothing. So the order of React effects and native events can't change the result.

## Consequences
- Controller tests replay every sequence of four taps over two rows, the settle timing, and every way a field ends. Render tests do the same on the real cells.
- Native focus still follows the controller (each cell's effect focuses or blurs its input), but nothing depends on it.
