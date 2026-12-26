# 0081 — A save saves, or says why where it was pressed

**Date:** 2026-12-26 · **Status:** accepted

## Context
"now save exersize is not working. button is getting clicked but no response and no saving and nothing" (the user, build 12). The exercise form refused to save without a main muscle
and said so only under that field, far off the screen from the Save at its foot. More than six columns were refused by the schema and ended as an unhandled rejection: no words at all.
Looking for more of the same: any fault that wasn't a `CommandError` left two forms' `saving` flag up for good (a dead button), and thirteen kinds of change logged their failure and showed nothing.

## Decision
- **One Save for forms** (`ui/SaveButton`: `useSave`, `SaveButton`). A press with a problem says the first one right above the button, in words that name the field; a press without one runs once,
  and a failure is said in the same place with the form kept. No form holds its own `tried` and `saving`.
- **The page goes to the field.** Wrong fields register with their page (`useProblemInView`, in every field, row and cell; `ProblemText` for a part without one), and a Save that can't save brings the topmost into view (`showProblems`). Only that press does: a field that turns wrong while it is typed in moves nothing.
- **A change no form waits for ends in `notSaved`** (`ui/notice/notSaved.ts`): a notice with the reason. `guarded` uses it for every failure, not only for refusals.
  Changes made on the server end there too, from the query client's `MutationCache`; one whose screen says the failure carries `meta.said`.
  `whyNotSaved` turns refusals meant for an agent (row ids) into the user's words.
- **Checked as a person would**: `scripts/device/everyday.mjs`, the phone check's round after an update.

## Consequences
A write with `.catch(console.warn)` is a bug. A Save is grey only when nothing was changed on a thing that exists; a new one always presses. A page never leaves on a failed change: what was filled in stays.
