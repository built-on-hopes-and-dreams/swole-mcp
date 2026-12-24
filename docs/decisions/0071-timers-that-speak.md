# 0071 — Timers that speak, and sets done by time

**Date:** 2026-12-24 · **Status:** accepted · **Builds on:** 0009, 0025, 0037, 0063 · **Supersedes:** 0009's `arm`

## Context
"A custom configurable preset timers or stopwatch (count up or down) with preset checkpoints with VOICE announcement … exercises like planks or
farmers carry where I need motivation to push when time is announced."

## Decision
- **A timer** (`timer_presets`, `timer_checkpoints`): counts up (a goal is optional and the clock goes on past it) or down; seconds to get into place; says the time
  every so often; counts the last seconds; and checkpoints of the user's own with words after the time. `cuesOf` works out everything it says, once,
  for the phone, the edit screen's preview and agents.
- **The phone's own voice** (Android text-to-speech), not recorded clips: a checkpoint's words are the user's. Only an English voice that is on the
  phone, so no signal changes nothing. With none, the app says so where timers are chosen and made; they still beep.
- **Music goes quieter for the words and comes back** (a short may-duck focus per line). Beeps still take no focus (0009).
- **JS hands over the whole run at once** (`schedule`): every beep and line with its moment. The native side posts them at uptime deadlines and holds a partial wake lock
  until the last, so a busy JS thread or a locked phone changes nothing.
- Nothing is said over the end's beeps.
- **Timing a set.** A stopwatch button on every live exercise that records time runs the exercise's timer against the set's own target. Stopping it writes the
  whole seconds, ticks the set and starts its rest. A countdown writes itself down; if the phone slept, as of when it ended, and the rest's end is beeped even then.
- **The clock of a set is never lost.** Ticking the set writes the time on it; another set's rest waits for it; timing another set or finishing the workout writes it down first.
- The first time, it asks which timer; that one is the exercise's from then on (`exercise_timers`, also in its settings).
- **Carries are done by time:** catalogue release 6 gives Farmer's Walk, Rickshaw Carry and Yoke Walk weight and time instead of weight and reps. Workouts keep the columns they were done with; a template starts with today's, as after any change to an exercise's columns.

## Consequences
- A new app build. `SYNC_PROTOCOL` 2 (new synced tables): an app from before says "Update Swole to keep syncing" and keeps its queue.
- iOS has no Swift side yet, as in 0009.
