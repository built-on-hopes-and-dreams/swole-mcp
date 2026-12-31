# 0112 — Equal columns are rows of their own

**Date:** 2026-12-31 · **Status:** accepted

## Context
The user, after changing their phone's screen zoom: "WHAT THE HELL IS THIS CALENDAR WHY IS EVERYTHING FALLING APART". Six dates stood in a row under seven weekday letters, so every date after the first week was under the wrong day.

The month was one wrapping row of 42 days, each `100/7 %` wide. At 384 dp (1080 px at a density of 2.8125) seven such days round to a hair more than the row, and the seventh dropped to the next.

## Decision
- **`ui/Columns` lays out every grid of equal columns:** a row of its own for each `of` children, which shares its width out with `flex`. Nothing in it can wrap. The month's letters and days, a night's figures, a row's facts and the recovery words use it.
- **`look.test.ts` refuses a column written as a share of a wrapping row.**
- **`scripts/device/calendar.mjs`** (round `screens`) reads the calendar at fifteen widths from 288 to 455 dp and three text sizes, and fails unless there are 42 days in six rows, each under its own weekday.
