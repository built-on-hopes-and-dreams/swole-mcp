# 0010 — Numeric fields use the app's own keypad, never the system keyboard

**Date:** 2026-12-13 · **Status:** superseded by 0011

## Context
Set values are typed mid-workout, often with sweaty hands and between sets. The system keyboard
looks different on every phone, can't follow our theme, covers a guessed amount of the screen, and
lacks gym keys (±2.5 kg). We want one themed pad with good performance.

## Decision
- Numeric fields stay real `TextInput`s, so focus, FocusDim, BlurOutside and prev/next keep working,
  but set `showSoftInputOnFocus={false}` (documented RN prop), `caretHidden` and `contextMenuHidden`.
- `ui/keypad/KeypadHost` (root) slides one pad up while such a field is focused:
  - Top bar: prev/next (`KeyboardController.setFocusTo`), the field's label, Done.
  - Keys: digits, ⌫ (long-press clears), ± step in the field's unit (2.5 kg / 5 lb / 1), a
    decimal point or part separator, and Next.
- Performance: keys never touch the JS thread.
  - Each key is a Gesture Handler tap whose `onBegin` worklet runs `applyKey` on the UI thread.
    It edits the field's text shared value.
  - The field (an animated `TextInput`) shows that value through animated props, so there is no
    React render per key.
  - The store and disk are written once, on blur.
  - Measured first in the dev build, before this design: a controlled TextInput took 50–90 ms from
    key to commit. Pressable vs raw touch made no difference, so React render + commit was the cost.
- Coming from a system-keyboard field (the title), `KeyboardController.dismiss({ keepFocus: true })`
  closes that keyboard. Android keeps it open on a focus change.
- `KeypadScrollView` adds the pad's known height at the end and scrolls the field above it. No
  keyboard events or guessed insets are involved.
- The first key after focus replaces the value (what select-all did before).
- Text fields (workout title, names) keep the system keyboard.

## Consequences
- No paste or voice input in numeric fields. A hardware keyboard still types (it's a TextInput).
- Screen readers get `keyboardkey` roles and labels on every key.
- Any screen with numeric fields must use `KeypadScrollView` (or leave room for the pad itself).
