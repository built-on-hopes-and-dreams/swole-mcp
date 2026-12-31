# 0109 — Every lifestyle setting is on the page of what it is about

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0056 and 0057's Profile > Lifestyle

## Context
The user: "in the lifestyle settings, most of the things can be moved into the lifestyle tab, the user currently has to go to settings and do that. only leave actual settings there. sleep target step target etc belong to their individual places", and then "why even diet type stays there".

## Decision
| What | Where |
| --- | --- |
| Sleep a night, work days, the morning check-in's reminder | Sleep > Sleep target (`sleep/target`) |
| Steps a day | Steps > Step target (`diet/step-target`) |
| Glass and bottle | Sizes, beside the water buttons (`diet/cups`) |
| Meals, their times and each one's reminder | Food > Meals and reminders (`diet/meal-slots`) |
| Diet type, workout marks a training day; nutrient reference and equations | Food > Targets, folded at its end (`DietBasis`) |
| The daily stack's reminder | Daily stacks |
| Measurement sites and schedule, the weigh-in's reminder | Weight, at its end (`body/sites`) |
| The weight rate's days | Weight, on the trend, where it already was |

- **Each lives in one place.** Profile > Lifestyle keeps what is about privacy or the whole app: hide numbers, cycle markers, the photo lock and its recovery phrase, and the health-data consent.
- **That page keeps its name.** The consent notice people agreed to says they can stop "in Profile, Lifestyle". Another name would make that sentence wrong, or ask everyone to agree again.
- **A target stands with its number:** one row with its value, or "Set". A page has at most one such entry, not a form.
- **Nothing stored changed.** The same commands write the same rows, so what was set and every reminder carries over.
