# Sleep

**Status:** in progress (P2-C screens done; Health Connect import, background task and workout "Fuel and rest" are P2-D)
**Owner area:** mobile, shared

## What
Log a night or a nap in two prefilled fields (More for in bed, trying to sleep, awakenings, minutes awake), check in each morning (how rested and how good, on a line of five steps; tags from a list), and see each night's stages, figures (each with its definition and source), vitals against your own normal, tags, naps, and over time: averages, need and debt, regularity and SRI, social jet lag, recovery signals and what affects your sleep.

## Where
- mobile routes `apps/mobile/src/app/(app)/(main)/sleep/`: `day` (sleep day), `log`, `checkin` (drawers), `trends` (weeks, and how the lifts went after short nights), `target` (drawer: hours a night and work days, ADR 0109).
- mobile features `apps/mobile/src/features/sleep/`: `SleepParts.tsx` (stage bar, hypnogram, metric grid and definitions, vitals, tags, over time), `SleepTrends.tsx`, `format.ts`, `entry.ts` (manual times), `hooks.ts`, `types.ts`; `features/lifestyle/cards.tsx` (Sleep card).
- shared: `sleep/metrics.ts`, `sleep/vocab.ts`, `commands/sleep.ts` (`list_sleep` computes every figure), `sources.ts`.

## Decisions
- ADR 0056 (screens; preferred source per night in list_sleep); 0054 (Health Connect); 0093 (trends live here); 0115 (one card for the night, the last nights as bars, tags from a list, steps to slide on).

## Gotchas
- A night's day is its waking date; the manual sheet puts an evening "fell asleep" on the day before (`manualInstants`).
- `list_sleep` returns every source's night; only `shown` ones count toward totals. Baselines are per source.
- Typed times go through `atTime`, not `atOnDay` (which returns now for today).
