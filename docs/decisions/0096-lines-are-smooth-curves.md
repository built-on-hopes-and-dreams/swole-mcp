# 0096 — The lines in graphs are smooth curves that show only what was logged

**Date:** 2026-12-30 · **Status:** accepted · **Extends:** 0024 (charts), 0093

## Context
"can we have smooth curves in all graphs" (the user). Three charts drew three straight-edged lines of their own: `LineChart`, `TimeChart` and `Sparkline`.
A usual smoothing (a spline, a moving average) rises above a peak or dips under a low, which would show a weight or a PR nobody logged.

## Decision
- **`ui/Curve` draws every line,** from `ui/monotone`: a monotone cubic (Steffen 1990). It goes through every logged point and stays between the two it joins, so it turns only at a point. Equal neighbours are joined flat.
- **One point** has no line (the chart's own dot shows it), **two** are joined straight.
- **More than two weeks without a reading** is the same curve, thin and dashed; **a workout still going** is joined by dots. Neither is filled under.
- **Bars stay bars,** target and reference lines stay straight, and the muscle shape stays angular: between two muscles there is nothing to show. A night's stages are steps.

## Consequences
- A new graph with a line uses `Curve`; how lines look is one edit.
