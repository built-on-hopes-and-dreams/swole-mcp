# 0083 — The exercise form is compact, with an effort percentage per muscle

Status: accepted (2026-12-26)

## Context

The form for an own exercise was four walls of chips (what is logged, main muscles, also works, equipment), long to
scroll. It asked for "main" and "also works" and split the work 2:1, though an exercise stores a share per muscle and
every statistic uses it (ADR 0021). The user asked for multi-select inputs, a percentage of the effort per muscle, and
a compact form.

## Decision

- **A list of any number of things is one row** (`ui/MultiSelectField`): what is chosen, and behind a tap a sheet of
  ticks that stays open until Done, searched when it is long. A choice can have parts (a muscle group its muscles):
  ticking the whole unticks its parts, and the other way round. Chips stay for a few short choices.
- **A muscle, or a whole group, is a row with its percentage** (`features/exercises/effort.ts`). A typed percentage
  holds; the others share what is left in the proportions they had, so the rows make 100% by themselves. Once every
  row was typed, the one typed longest ago gives way. Typing more than 100% is said, with one tap to make it fit.
- **Nothing is lost by looking.** An exercise with more than five muscles (one filled in from the library) shows its
  groups; the muscles in a group keep their proportions, and untouched shares are stored back exactly.
- "Main" and "also works" are gone, with `sharesFromPick` and `pickFromShares`: the biggest share is the main muscle,
  as everywhere else (`mainMuscleGroup`).

## Consequences

- No table, command or agent tool changes: `create_exercise` and `update_exercise` already take the shares.
- Volume per muscle, the body map, the radar and the muscle filters follow the percentages at once, for past workouts
  too, since they are worked out from the exercise as it is now. Sets, records and an exercise's own volume don't depend on them.
