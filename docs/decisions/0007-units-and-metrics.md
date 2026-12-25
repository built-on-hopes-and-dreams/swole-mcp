# 0007 — Units and metrics: SI storage, semantic quantities, metric definitions

**Date:** 2026-12-13 · **Status:** accepted; "falls back to metric for anything missing" superseded by 0031; the `stature` quantity by 0073 (a height is a `body_length`)

## Decision
- **Store SI, always.** Every measured number in the DB and API is SI or an SI-derived base: metres, kilograms, seconds, kelvin, joules, m/s, s/m, m³. Column and field names carry the unit (`stature_m`, `bodyMassKg`). Units exist only at the UI edge.
- **Quantities are semantic, not physical.** `distance`, `stature` (height) and `body_length` (waist, arms) are all lengths, but people show them in km, ft+in and cm/in. Likewise `load` vs `body_mass`. The catalog is `QUANTITIES` in `packages/shared/src/units.ts`; adding one there adds it to preferences, inputs and formatting.
- **Units are data**: `UNITS` (linear factor + offset, or compound `parts` such as ft+in, st+lb, h:mm:ss). Ids are persisted, so never rename them; add new ones.
- **Preferences** = `{ system: metric | imperial | custom, custom: overrides }` on the profile (jsonb). `resolveUnits()` falls back to metric for anything missing, so a new quantity needs no data migration.
- **Metric definitions** (`packages/shared/src/metrics.ts`) say what a value *means*: quantity, direction of progress (`better: higher | lower`), and `loadRole` (external / added / assisting / bodyweight). An assisted pull-up's `assistance` is a `load` in kg, but more of it is easier. `effectiveLoadKg()` is the one place that combines them. Exercises will declare their metrics; sets will store `{ metric, value_si }`; charts and progression formulas read the definition instead of hard-coding cases.

## Planned (not built yet)
- DB: `metric` ids on set values (`set_values(set_id, metric, value_si double precision)`), checked against the shared catalog (enum or lookup table generated from it).
- Display rounding / plate increments per unit (2.5 kg vs 5 lb) as unit metadata.

## Rejected
- Storing the value plus the unit the user typed: every chart and formula would have to convert, and mixed-unit history becomes a bug source.
- A units library (convert-units and similar): those libraries are physical-only, with no semantic quantities and no compound display. The conversion math is a few lines; the semantics are the actual product.
