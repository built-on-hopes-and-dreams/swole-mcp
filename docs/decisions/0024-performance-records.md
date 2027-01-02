# 0024 — Performance metrics, medals and in-app notices

**Date:** 2026-12-14 · **Status:** accepted · Fills the `workout.records` slot reserved in ADR 0023

## Decision
- **Metrics are derived, exercise-agnostic.** `packages/shared/src/performance.ts` lists `PERF_METRICS`. Each one says which columns it needs (`applies(facts)`), so an exercise gets exactly the metrics its columns and body fraction allow. Nothing reads an exercise's name. Values are a pure function of (exercise facts, logged set), in SI.
  - Set metrics: e1RM, heaviest weight, least assistance, best set volume, reps at a weight, most reps, longest distance, longest time, fastest pace, top speed, height, level, calories.
  - Session metrics (one workout's total for the exercise): volume, reps, distance, time.
- **Formulas.**
  - Effective load = body fraction × body mass + weight + added weight − assistance (`effectiveLoadKg`, ADR 0007). Body mass is the workout's weigh-in, else the profile's.
  - e1RM is Epley, `load × (1 + reps / 30)`, with reps capped at 20, as far as the formula was tested (12 until ADR 0122). One rep is the load itself. It is the same formula as the Stats summary, so the two never disagree.
  - Set volume is effective load × reps. Heaviest is the logged weight plus added weight (no body mass, so it reads like the number you loaded). Pace is the pace column, else time ÷ distance.
  - Reps-at-weight is a grouped board: sets compare only with sets at the same logged weight. It is ranked and shown on sets, but not charted.
  - Only completed sets of counting types (not warm-up or cool-down) take part. A set with a reps column needs at least one rep.
- **A medal is a new value in the top 3.** Rank = 1 + the number of distinct earlier values that are strictly better. A value that equals an earlier one earns no medal, so repeating your best is not a record. A medal also needs to beat at least one value from an earlier workout (by start): with only two earlier sessions, the worst of the three is not "bronze", and climbing through today's own lighter sets earns nothing. Its place counts today's earlier-ticked sets too, so repeating today's best earns none. An exercise's first session earns no medals: there is nothing to beat yet.
- **A PR is a set (or a session total), not a metric.** One heavier set often beats e1RM, heaviest and set volume at once: it is stored as three records but counted and listed as one PR with its best medal (`recordAchievements`). The PR count in the workout, the records on the recap and workout pages, list rows and the medal counts all count this way.
- **Live, then persisted.** During a workout the phone ranks each completed set as it is ticked (`rankWorkout`). Live medals are derived, never stored: unticking or resetting a set removes its medal and dismisses its notice, and later sets re-rank. When the workout finishes, the same function runs once more, against the same earlier workouts and from the same cached boards (`liveRecords.ranksFor`), and its medals are written to `workout.records` with their rank. Only the set the lifter just ticked or changed makes news (one notice per change, with its session total when that moved up too); sets that only re-rank because another was unticked change quietly.
- **Records are events.** A stored record says what that workout earned when it finished. Deleting an earlier workout, a later edit, or changed exercise facts never rewrite it. What is current (best, top 3, charts) is always derived from the log, so it stays right after any change. If finished workouts become editable, an edit re-runs `rankWorkout` for that workout against the workouts before it and replaces only its own records.
- **Charts** (`exerciseSeries`): one point per session (its best set, or its total), the latest session as "now", the best (earliest when tied), and the top 3 with the first set that reached each value. Tapping a point shows that session (date, workout, value) with a button to open the workout. The chart shows the last 30 sessions. The Top 3 list there is "your three best ever", so its medals also mark values from an exercise's first session, which earned no record when logged. A workout in progress adds its best so far as a last point, joined by a dotted line and drawn hollow, with its live medal as the ring (finished rings at or below that medal move down a place while it runs, since a live medal is always a new distinct value); it turns solid when the workout finishes (then it is in the log and its live point is dropped, so it never shows twice). Now, Best and Top 3 stay finished-only, because live medals can still change. Tapping the live point offers "Back to workout".
- **In-app notices are generic.** `ui/notice` is a small queue any feature can call (`notices.show`). A notice has a key (a newer one with the same key replaces it), a lead (e.g. a medal), a title, a line, an optional action and a time to live. PR notices use the set id as key, so a reset can take its notice down, and share one group, so a newer PR replaces the last. Whoever posts a notice also announces it to screen readers.
- **Medals are theme tokens and a glyph slot** (`colors.gold`, `silver`, `bronze`, glyph `medal`), so seasonal themes can restyle them (ADR 0002).

## Why not
- Storing live PRs as they happen: they would need clearing on every untick, reset, delete and reorder. Deriving them makes those cases free.
- Recomputing a finished workout's medals on every read: a medal earned in March would disappear when an April workout is deleted or a body fraction is corrected. The user asked for permanent records.
- A chart library: `react-native-svg` is already in the app and draws what we need, with no native rebuild.
- Ranking with a list per board that is searched linearly: boards are built sorted (O(n log n)) and searched by bisection, and the history boards are cached until the log changes, so a tick ranks only the workout's own sets.
- Push notifications: these are in-app notices only. A system notification for PRs can come later on top of the same queue.

Update (2026-12-26): a done set's sheet in a running workout has two tabs, **Performance** (open first) and **Set
settings**; a set still to do has only its settings and no tabs (the user's request). The sheet keeps
one height whichever tab shows (`ui/Panes`: both laid out, one seen; the note box has two lines and scrolls inside), and
Type and Rest after are name-and-value rows, the rest without presets.
