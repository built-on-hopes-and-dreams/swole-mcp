# 0020 — Haptics by meaning, on the system's own feedback

**Date:** 2026-12-13 · **Status:** accepted; the per-constant API branch is a platform branch under 0031 (no catch for builds without the module)

## Context
The user asked for haptic feedback on keypad keys, the set tick, opening/closing a card, turning a
duration dial and reordering exercises, the last two "like a mouse wheel". Nothing in the build did
haptics (the workout alert module only vibrates at the end of a countdown, ADR 0009).

expo-haptics is the Expo module for this. On Android its `performAndroidHapticsAsync` calls
`View.performHapticFeedback` with the system constants (KEYBOARD_TAP, CLOCK_TICK, CONFIRM,
SEGMENT_TICK…): the same clicks as the system keyboard and time picker, no VIBRATE permission, and
it follows the phone's touch-feedback setting (https://docs.expo.dev/versions/latest/sdk/haptics/).
react-native-timer-picker has a `pickerFeedback` callback for exactly this, fired once per step.

## Decision
- `lib/haptics.ts` exposes `haptic(kind)` with meanings, not effects: `key`, `tick`, `card`,
  `dial`, `slot`, and `go` (the primary action and switching section, added by 0032). Each maps to an Android constant, with a fallback where the constant is newer
  than the phone (CONFIRM is Android 11, SEGMENT_TICK 14), and to an iOS generator.
- Fire and forget: nothing awaits the native call; a build without the module plays nothing.
- Stream kinds (`dial`, `slot`) are paced to one every 35 ms (`lib/hapticPace.ts`, tested): a slow
  turn ticks every step, a fling ticks at a steady detent rate instead of buzzing.
- Dial: the picker's `pickerFeedback`. Reorder: a UI-thread reaction on the target slot, one tick
  per slot passed. Card: the header tap only (not auto-advance). Tick: ticking, not un-ticking.

## Consequences
- Adding expo-haptics is a native change: `npm run android:local -- --clean` once.
- No haptics when the phone's touch feedback is off; that is the user's system choice.
