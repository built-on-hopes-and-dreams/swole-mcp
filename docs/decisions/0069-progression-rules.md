# 0069 — A progression rule belongs to the exercise

**Date:** 2026-12-24 · **Status:** accepted · **Builds on:** 0023, 0026, 0028, 0048

## Context
"Automatic progression rules for each exercise … globally adding set progression rules to exercises so it autopopulates targets
based on prev performance irrespective of templates." swole-gpt chose from a list of named schemes per template exercise; the user asked not
to be shaped by it.

## Decision
- **One rule covers every kind of exercise.** Something climbs (reps, seconds, metres, calories, level…) from a bottom to a top by a step; at the
  top the weight goes up and it starts again. Bottom = top is linear progression; no top is open-ended (rep or time progression); a top with no weight step is capped.
  The top counts once every planned set reached it (or as many as were ever done before): a workout left half done never adds weight.
  After a number of misses in a row at one weight it goes lighter. `packages/shared/src/progression.ts`, pure.
- **It is stored on the exercise's settings** (`exercise_progressions`), not on a template: every plan the exercise stands in starts with today's targets.
  It may set up the sets too (warm-ups as a percent of the working weight); without that, the template's sets or the usual number.
- **Applied when a workout gets the exercise** (started from a template, added, swapped in), from the last finished workouts, each side of a
  left/right exercise from its own last time. Nothing is worked out later or in the background, so targets never move under the user.
- **The workout keeps what the rule did** (`workout_exercises.progression`: start, heavier, more, same, lighter, top) and the card says it in one line.
- "Update template" leaves rule-filled exercises alone, or each week's numbers would be offered to the template. A set added by hand to such an
  exercise is not offered either: the rule's own sets are where that is said.
- **The rule screen shows the very sets the next workout would start with**, worked out from the user's own history as they change it.
  It names things and explains nothing on its face (user, Dec 24): one dropdown of named kinds (Double, Linear, Rep/Time/…, Capped progression), compact
  value cells beside short technical names (rep range, load increment, deload), and what each means behind an info button. The names are the same on the
  workout card and the exercise page (`typeName`), and what a rule did reads the same to agents (`progressionStepName`). A new rule begins filled in with a sensible one, so using it is one tap.
- There is no one rule for all exercises at once: a rule names numbers (8 to 12, +2.5 kg) that only fit one exercise.

## Consequences
- The phone builds a started workout with the same function and the same reads as the command, so its first frame already has the targets (0003).
- A rule that no longer fits (the exercise lost the column it climbs) is dropped with a notice (`progression_removed`), never half applied.
