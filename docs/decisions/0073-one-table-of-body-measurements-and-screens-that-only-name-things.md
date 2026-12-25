# 0073 — One table of body measurements, and screens that only name things

**Date:** 2026-12-25 · **Status:** accepted; superseded by 0074 (input boxes and page headers) · **Changes:** 0007 (no `stature` quantity), 0033 (`NavRow`), 0056 (tape readings)

## Context
"why is height and body measurements seperate metrics, isnt it configuration-driven in the backend. height is a body measurement" and "keep the height
and weight in body measurements, not just the frontend, all measurements belong there" (user, Dec 25). Units and the tape sites were configuration;
height was a column of the profile (one value, no history, its own "Height" unit) and weight had a table of its own.

"remove usernames are permanent, email is permanent etc labels. they are leaking requirements. also dont keep disabled inputs", the same complaint as on
the progression screen the day before: screens explained their rules in lines under every control.

## Decision
**Measurements**
- **One list says what can be measured** (`BODY_MEASUREMENTS`, shared `body.ts`; lookup `app.measurement_kinds`): each kind's quantity, range, whether it has
  sides and poses, whether it is essential, and a unit it is read in instead (inches → feet and inches for a height). A new kind is a line there.
- **One table holds every reading**: `app.body_measurements` (kind, side, pose, `value` in the quantity's SI unit). `weigh_ins`, `circumference_readings`,
  `tracked_sites`, `measurement_sites` and `profiles.stature_m` are set aside in the schema `old_measurements`; the migration carries every row over with its id, day and version, rewrites the change
  log so older changes can still be undone, and stops if a row is missing. The profile's height and weight are the latest readings of those kinds.
- **One set of commands**: `log_measurements`, `update_measurement`, `delete_measurement`; `log_weight` stays as the short form of the commonest one. Onboarding
  records the first two through the same code.
- **One unit for lengths of the body.** Someone who had chosen feet and inches for height and centimetres for the tape now has one choice for both.
- Weight and height are `essential`: workouts and targets need them, so they ask for no health-data consent and stay in reach before it. Everything else does.
- Body fat, composition, sleep and photos keep their own tables: a fraction by method, imported series and files are not a length or a weight at a time.
- `SYNC_PROTOCOL` 3: an older app says "Update Swole to keep syncing" and keeps its queue; the update rewrites that queue in today's words (`data/outbox.ts`).

**Screens**
- **A screen names things; what they mean is behind an ⓘ** (`about` on `PageHeader`, `Section`, `FieldFrame` and its fields, `ToggleRow`, `ChipChoice`). Lines in
  view say something of the user's: a value, a date, an error, what they are about to agree to (an agent's permissions, a consent).
- **Nothing is a disabled input.** What can't be changed is plain text with a lock (`LockedField`, `Lock`); holding the lock shows why.
- **Inputs have no line under them.** Text, choices, dates and times sit in one filled box (`FieldFrame`); a number is a value cell only as wide as it needs, beside
  its name (`CellField`, `SettingRow`) or under it in a grid (`stack`). The box's outline appears for two things only: the accent while editing, danger while wrong
  (with the reason in words).
- **Menus are tiles** (`TileGrid`): an icon and a title. The same grid shows facts with a value (units), flat; a tile is filled only when it can be pressed.
  Columns follow the width and the text size (`tileLayout`): two on a phone, since a third would cut "measurements" at 360 dp.
- **`NavRow`** is the title first, an icon for an action or a place, and a `detail` only for what tells the user's own things apart.
- **`Segmented`** is one choice of a few in one row (days on Home, the unit system).

## Consequences
- Going live needs the migration, the API and a new app build together; build 11 stops syncing (it keeps what is typed) until it is updated.
- Weight queries must name their kind (`latestQuery('weight')`, `kind_id = 'weight'`): the table holds lengths too.
- Rejected: a view over the old tables (two write paths and two sets of commands would stay); one unit choice per kind (twelve choices for what is one).
