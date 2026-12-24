# 0068 — The user says which sets count, and each side of the body is its own

**Date:** 2026-12-24 · **Status:** accepted · **Builds on:** 0024, 0029, 0039, 0047, 0067

## Context
Which set types counted (not warm-ups, not cool-downs) was a constant in the code. The user asked for "a configuration in user
prefs that decides what sets counts instead of hardcoding warmups", with left and right counted "asymmetrically on each side",
shown "without cluttering the dashboards and readings with left and right".

## Decision: counting
- `app.set_type_counts`, a child of the profile: one row per type the user chose about (warm-up, drop set, to failure, cool-down).
  Working, left and right sets always count. A choice is stored even when it equals the default, so a new default never flips it.
- **One meaning everywhere.** `StatContext.counted` is required wherever something is added up: totals, records, charts, the calendar,
  the 3D body, agents' answers. The stats cache keys on it, so a change re-derives everything.
- **Medals already earned are never rewritten.** The settings screen says both: totals follow the choice, past workouts too; medals stay.
- A friend's workout counts by **its owner's** choice (`SharedWorkout.counted`), so it reads as it does on their phone. A leaderboard
  counts everyone by **the reader's**, or two rows couldn't be compared and the reader's own row would not match their screens.
- The done/total badge on a card counts ticks, not what counts: a warm-up is still something to tick.
- It is changed in Profile > Training. Agents read it (`get_profile`, `get_reference`) and can't change it: a changed rule moves every number.

## Decision: sides
- A left and a right set are **one** set (`setCount`), done one side at a time; the side with more decides.
- Muscle work is kept per side (`SideWork`). A set of one side works that side; everything else is split evenly.
- **The 3D body carries it.** Each half of the body has its own colour, so an uneven week is seen without a word of text.
- Words appear only when the sides differ by 5% or more, on the muscle's own bar or when it is tapped: "Left +20%", "Left only".
  Under the untouched body one line names the most uneven muscle from 10% on, since a small difference in shade is easy to miss.
  The radar, Home's numbers and the calendar never mention sides.

## Consequences
- The body's shader takes two heats per muscle and picks by the vertex's side. `API_CONTRACT_VERSION` 4.
