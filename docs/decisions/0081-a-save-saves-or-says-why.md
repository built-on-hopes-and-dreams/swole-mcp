# 0081 — A save saves, or says why where it was pressed

**Date:** 2026-12-26 · **Status:** accepted

## Context
"now save exersize is not working. button is getting clicked but no response and no saving and nothing" (the user, build 12). The exercise form refused to save without a main muscle
and said so only under that field, far off the screen from the Save at its foot. More than six columns were refused by the schema and ended as an unhandled rejection: no words at all.
Looking for more of the same: any fault that wasn't a `CommandError` left two forms' `saving` flag up for good (a dead button), and thirteen kinds of change logged their failure and showed nothing.

## Decision
- **One Save for forms** (`ui/SaveButton`: `useSave`, `SaveButton`). A press with a problem says the first one right above the button, in words that name the field; a press without one runs once,
  and a failure is said in the same place with the form kept. No form holds its own `tried` and `saving`.
- **The page goes to the field.** A field whose error appears reports itself (`useProblemInView` in `FieldFrame` and `ChipSelect`) and the scroll view brings the topmost into view.
- **A change no form waits for ends in `notSaved`** (`ui/notice/notSaved.ts`): a notice with the reason. `guarded` uses it for every failure, not only for refusals.
  `whyNotSaved` turns refusals meant for an agent (row ids) into the user's words.
- **Checked as a person would**: `scripts/device/everyday.mjs`, the phone check's round after an update.

## Consequences
A write with `.catch(console.warn)` is a bug. Greyed-out Saves stay where the form is one or two fields in view.
