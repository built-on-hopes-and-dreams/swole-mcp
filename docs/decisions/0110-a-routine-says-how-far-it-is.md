# 0110 — A routine says how far it is

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0025's three numbers

## Context
A routine's page led with Done, Missed and To go in a row that hung to the left, where an open routine's To go read "Open". The user: "even this looks bad", "i mean the overall visual balance is bad", "gradient can be there too".

## Decision
- **One answer, in the middle.** "12 of 48", a rail across the whole card under it, and under that one fact at each end: when it started, and when it ends (or how many are done in total). Missed stands between them, and only when there is one.
- **An open routine counts its week.** It has no "of", so its card is about this week: a part of the rail for each of the week's workouts. When this week has none it is the next week that does.
- **`routineProgress`** (shared) works it out from the overview. Under carry a missed day is not a workout of its own: that workout stands on a later day.
- **Shared with other cards:** the card in the theme's colours and the rolling digits are the dashboard's (ADR 0107); the rail is the running workout's (`ui/Rail`).
- **The top of the page stands on one axis:** the note is centred over the card, and Edit and More are the same width (`EditAndMore`, on every page that has it).
