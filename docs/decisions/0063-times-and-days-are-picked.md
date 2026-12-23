# 0063 — Clock times and near days are picked, in the phone's own clock

**Date:** 2026-12-23 · **Status:** accepted · **Builds on:** 0039, 0045 · **Supersedes:** 0055 departure 7 (times typed as HH:MM)

## Context
Clock times were text fields with a pattern to match. On Android they opened the letters keyboard (`numbers-and-punctuation` exists only on iOS), so "abcd" could be typed as the time someone fell asleep, and the only help was an error.

## Decision
1. **One time field.** `ui/TimeField` shows a time and opens the clock wheels on itself (`ui/duration/ClockPopover`): an hour and a minute, never text, so a wrong time can't be entered. In a 12-hour clock "10 PM" is one row of the hour wheel. A tap outside keeps what shows; optional times have "No time" under the wheels. Used for sleep, weigh-ins, body fat, food entries, daily stacks, meal slots and reminders. It shares its panel (`WheelPanel`) and its mid-fling reading (`dialCapture`) with the duration wheels.
2. **The phone's clock setting.** `modules/phone-clock` (our own module, no package) reads "Use 24-hour format"; JavaScript's Intl knows only the language's habit. `lib/clock` is its one reader and reads it again when the app comes to the front. Every time on screen goes through `useClock`. Stored times stay "HH:MM" and instants.
3. **Days near today** (a routine's first and last day) open a month (`features/calendar/DayField`, on `DayGrid`, the calendar the food day jump uses too). A date of birth stays typed digits: it is decades of months away.
4. **What opens on a field waits for the keyboard to go** (`ui/keyboard/useKeyboardsGone`), so it is placed where the field comes to rest.

`test/inputs.test.mjs` fails on a typed time, a date typed anywhere but the date of birth, a keyboard Android lacks, or a time shown any other way.

## Consequences
- The new module needs a new app build; an over-the-air update can't bring it to an older one.
