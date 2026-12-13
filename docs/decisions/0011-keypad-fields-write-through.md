# 0011 — Keypad fields write through on every key (supersedes 0010)

**Date:** 2026-12-13 · **Status:** superseded by 0013 (store writes) and 0014 (field state and routing) · Supersedes 0010

## Context
ADR 0010 kept the typed text in a UI-thread shared value and wrote the store once, on blur. Three bugs came from that one choice:
- Typing a rep and tapping the set's checkbox saved the old value: the checkbox ran before the blur commit.
- Select-and-overwrite didn't work: the worklet only knew "first key replaces", not the real selection (`caretHidden`, `contextMenuHidden`).
- A focused, centred single-line `EditText` keeps `requestDisallowInterceptTouchEvent(true)` while it can scroll horizontally, so a scroll that started on a cell was ignored.

## Decision
- The field is a controlled `TextInput` with `value` + `selection`. Every key, paste or hardware keystroke runs the pure `ui/keypad/applyKey.ts` (replace selection / insert at caret, like a normal keyboard) and commits to the store at once. Disk is still debounced by the store (300 ms).
- Keys reach JS through `scheduleOnRN`, in order, so a key pressed before the checkbox is always in the store first.
- Native selection is on (handles, select-all on focus, long-press select). No `caretHidden` / `contextMenuHidden`.
- Unfocused cells are a `Pressable` over a `pointerEvents="none"` input, so a touch that starts on one can always scroll the list. The focused cell is `multiline` with `numberOfLines={1}`, which releases the scroll lock on move.
- Free-text notes (`NoteField`) and duration popovers follow the same rule: commit when the value changes, not when the field closes.

## Consequences
- One React render per key on the field. Accepted: correctness first; the cell is small and memoised.
- `applyKey` is unit-tested in node (`npm test -w @swole/mobile`).
- Paste now works in numeric fields (sanitised to digits, one dot, separators).
