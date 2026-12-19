# 0022 — Own exercises choose their own columns

**Date:** 2026-12-14 · **Status:** accepted · Supersedes the "what you log" presets of 0021 (five fixed kinds) · Document shape superseded by 0047

## Decision
- **The create form picks columns, not a kind.** "What you log" is any mix of `CUSTOM_METRICS` (weight, assistance, reps, level, distance, height, time, speed, pace, calories), plus one choice: "Lifts your body weight" (No / Part of it / All of it, `BODY_SHARES`). `columnsFromPick` (shared) turns that into the exercise's `metrics`, `bodyFraction`, starting values and categories; `pickFromColumns` reads it back for editing.
- **Same data shape as before.** An exercise is still `metrics: MetricId[]` (the set's columns, in one fixed order) + `bodyFraction`. Weight on a move that lifts the body is stored as `added_load`; assistance only exists there. The new metric ids (`speed`, `calories`, `level`, `height`) are appended to `METRICS`, each with an existing quantity, so units, the keypad and column headers already handle them.
- **Logged values stay as they were.** A workout exercise and a template keep their own copy of `metrics` when the exercise is added, and sets store `values` by metric id. Changing an exercise's columns changes future workouts only; the stats cache sees the new columns through its fingerprint and rebuilds.
- **Stats follow any column.** `progressKind` is the estimated 1RM when there are reps plus a weight or body weight, else the first column in `PROGRESS_ORDER` (reps, distance, time, height, level, speed, calories, pace, weights). Bests respect each metric's `better` (lowest pace wins).

## Why not
- More presets: any fixed list misses someone's move (sled push for distance and weight, box jumps for height, bike for level and calories), and each new combination would be a code change.
- Free-form custom metrics (name + unit typed by the user): stats, units and the keypad need to know the quantity and which way is better; a fixed vocabulary that grows in shared code keeps all of that working. Add an id to `METRICS` + `CUSTOM_METRICS` when a real move needs one.
