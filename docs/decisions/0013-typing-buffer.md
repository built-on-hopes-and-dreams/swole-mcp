# 0013 — Keystrokes go to a store buffer, not React state (supersedes 0011's write per key)

**Date:** 2026-12-13 · **Status:** accepted; the 500 ms pause now saves to disk only (0014) · Supersedes the "commits to the store at once" part of 0011

## Context
ADR 0011 wrote every key to the active-workout store. The active screen selects the whole workout, so each key re-rendered every card on the screen before the digit appeared: visible lag on the keypad (reported on the emulator the same day). The bug 0011 fixed must stay fixed: ticking a set right after typing has to save the typed value.

## Decision
- The field shows each key from its own local state: only that cell re-renders per key.
- Each key also goes to the store's typing buffer (`features/workout/typingBuffer.ts`): latest edit per field, outside React state, so it renders nothing.
- The buffer is applied as one store update when typing pauses (500 ms), when the field blurs or unmounts, when the app goes to the background, and before every other store action. `completeSet`, `finish`, sheets and deletes therefore always act on what was typed.
- Same for exercise and set notes (`typeNote`, `typeSetNote`).

## Consequences
- Totals and stats catch up after the pause or on blur, not on every key.
- A new action needs no special care: the store wraps all actions to flush the buffer first.
- Selection, type-over and touch handling from 0011 are unchanged.
