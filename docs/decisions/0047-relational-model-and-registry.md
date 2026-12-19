# 0047 — Relational data model: typed tables in schema `app`, one table registry

**Date:** 2026-12-19 · **Status:** accepted (branch claude/relational-schema; built in stages) · **Supersedes:** 0008's document outbox and whole-row last-write-wins, 0021's one-document exercises, the document shapes of 0022, 0023 and 0025, and 0023's reuse of plan ids in workouts

## Context
Every synced table stored `(id, user_id, doc jsonb, sync columns)`: workout exercises and sets lived inside JSON, there were no foreign keys and no database checks, and every server function (`sync_pull`, `sync_push_rows`, `command_load`, `command_commit_rows`) repeated one branch per record type. The owner asked for a proper relational design for the five-year vision, with no fallbacks. The design was settled in a three-planner contest; its build spec is the source of every rule below.

## Decision
- **Every domain fact is a typed column in a typed table in schema `app`.** JSON appears only in the change log (row images, command input and output), notices, errors and job payloads: history and messages, never state.
- **The tenant is `app.accounts`; `owner_id` leads every primary key.** Catalogue exercises (`cat-…`) and foods (`f-…`) belong to the fixed catalogue account `00000000-0000-0000-0000-0000000000ca`. A reference to "a catalogue or my own" exercise or food stores a generated `*_owner_id` (catalogue account for a catalogue id, else the row's owner) and uses a composite foreign key, so a row can never point at another user's exercise or food.
- **Templates and workouts are separate tables with the same child shape** (instance, instance columns, instance set types, sets). A workout points at its plan through `template_exercise_id` and `template_set_id` instead of reusing ids (0023's reuse broke the second start of a template).
- **Set values are columns `m_<metric>`.** `metric_mask` on the instance says which columns it declares; sets carry it through a composite foreign key `ON UPDATE CASCADE`, and one CHECK refuses a value for an undeclared column. The database enforces only today's value rules: finite and ≥ 0.
- **Vocabularies are lookup tables with text keys** (rows never deleted; a value leaves with `retired_at`). Small state fields are `text + CHECK`. No Postgres enums, no arrays.
- **Lists edited concurrently use fractional `position text collate "C"`, ties by id, no unique constraint.** Small fixed lists use integer positions with deferrable uniques.
- **Foods are immutable revisions.** An entry points at `(food, revision)`; nutrient columns carry their unit in their name (`protein_g`, `iron_mg`, `vitamin_b12_ug`, energy in J), the one exception to "everything SI" (lifestyle 2.2).
- **No unique constraint on names.** `onSameName: 'number' | 'keep'` keeps both of today's behaviours (the app's "Push 2", agents' kept duplicate with a notice).
- **One TS registry** (`packages/shared/src/db/registry.ts`) holds per-table metadata: rank, root, key, read class, agent write scope, delete mode, column writers, phone indexes. `npm run db:registry` writes the registry block of the baseline (`sync.tables`, `sync.column_writers`, `sync.register` calls) and `SCOPE_OF_TABLE`. Hand-written DDL is the truth for structure; `npm run db:gen` introspects a migrated database into `schema.gen.ts`, `rows.gen.ts` (zod row codecs) and the phone's `mirror.gen.ts`. `npm run db:check` regenerates everything and fails on any difference.
- **One squashed baseline** (`supabase/migrations/20261220000000_baseline.sql`). No data migration: there are no real users. Existing `auth.users` are adopted with empty profiles and onboard again (onboarding needs a first weigh-in; `profiles.body_mass_kg` is gone).
- **The lifestyle tables (diet, body, sleep, steps) are created in the baseline**; their commands and screens are phase 2.

## Why
- The rule lives in one place: structure in the DDL, behaviour in shared handlers, metadata in the registry. Adding a table is DDL, one registry entry and the generators; pull, push, snapshot, export, undo, audit, RLS and live updates follow.
- Keys that lead with `owner_id` keep RLS free of joins and make hash partitioning by owner possible without re-keying.

## Consequences
- Every document reader (handlers, stats, records, social SQL, phone stores) is rewritten on rows. Old code is deleted, not kept beside the new.
- The CHECK grammar the generator understands is fixed (build spec §10.3, plus the two-column forms `split_part(x,'/',1) = y::text` and `x = y::text || '…'` the baseline uses); anything else is a named trigger.
- Supabase's Data API does not expose `app`, `sync` or `private`.

## Where the build departs from the build spec (found by the tests; each the fix closest to its intent)
- **Roots `consents` and `data_sources` have `version`.** The spec's DDL left it out, but they are roots in the registry and `sync.stamp` sets `version` on every root write, so any command writing them failed.
- **`sync.stamp`'s no-op check leaves out stored generated columns.** In a BEFORE trigger they are still null in NEW, so every update of a table with `day` or `*_owner_id` looked like a change and was logged. `sync.register` passes the table's generated columns to the trigger.
- **`app.delete_account` deletes owned rows children first** (registry rank, descending) before the account row. The single cascade from `accounts` checked a no-action reference (a workout's own exercise) before the other cascade path had removed the referencing row, and failed.
- **Foreign-key indexes added** where nothing found the referencing rows of a deletable parent: `exercise_preferences (exercise_owner_id, exercise_id)`, `cheers` and `comments` by workout, `reports` by reporter, target, comment, share and workout, `notifications` by actor, share and workout. The structure test accepts an index whose leading columns name one row of some FK's parent (one instance's sets), so the biggest tables gain no index.
- **Avatar policies** carried over inline `coalesce(auth.jwt() ->> 'client_id', '') = ''` in place of `public.is_first_party()`, which went with the squash.
- **The lookup seed is `00_lookups-<sha8>.sql`**, not `00_lookups.sql`: `supabase db push --include-seed` runs a seed file once, so a changed vocabulary must be a new file (the vectors seed already works this way).
- **Retired catalogue exercises are archived** (`archived_at`) as well as carrying `replaced_by_id`, as they were tombstoned before; one that leaves the source unlisted is archived too.
- **The mirror** writes a column-list `on delete set null (col)` FK without an action (SQLite would null `owner_id` too; the FK graph keeps the action for the engine), a `nulls not distinct` unique as a unique index over `ifnull(col, '')`, regexes as GLOB plus length tests, and LIKE as GLOB.
- **An insert of a key that already exists takes no change number** (fixed in stage 2): `sync.stamp` probes the key before it stamps, so `insert … on conflict do nothing` on an existing row neither bumps the counter nor signals the phones.
- **`change_sets.keep_until` is NOT NULL**: app change sets keep 90 days, agents' and the system's 2 years (owner's answer O1); `sync.purge_expired` drops them in batches and moves `min_seq`.
- **Doors the spec didn't list**, all security definer and executable by `swole_api` only: `sync.signal_editing(jsonb)` (the "is editing" hint on the owner's own topic), `app.claim_push_token` and `app.drop_push_tokens` (tokens are unique across accounts), `app.username_available` (usernames are unique across accounts; RLS shows the API one profile), `app.touch_access_grant` (an agent's call records "last used"; the agent's actor may not write grants).
- **Social doors are `app.social_*` on the new tables**, asking `app.can_view` for every audience question. Two shapes changed: a social function returns a workout as its rows (`app.social_workout_rows`) and the API makes viewer copies through the workout aggregate; the limits (`SOCIAL_LIMITS`) are passed by the API as one `lim jsonb` argument, so they keep one source now that `social_limit()` is gone.
- **Social actions stay REST routes over `app.social_*`** (requests, cheers, comments, tags, blocks, reports), not change-set commands: those tables are server-owned, not synced, and a change set is the owner's log of their own rows.
- **A block keeps the other's tags as rows.** A tag (`workout_companions`) is the owner's synced row and can only change through the owner's command; a block deletes the tag's answer and the notifications both ways, and every view leaves a blocked person out.
- **A tag is answered by its workout's item key** (`POST /v1/social/tags/workout.<owner>.<id>`); there is no tag id any more (`notificationItem.tagId` is gone, `tagStatus` stays).
- **Commands that edit one part of a document (the editors' fine-grained commands) are app-only**, except `rename_template` and `copy_template`, which agents may call. Agents keep the whole-document commands under their version check.
- **`version` and `idempotencyKey` are optional in the shared schemas** (the phone's commands carry neither: the app is ordered by mutation ids and resolved column by column); the runner refuses an agent's write without a key, and `checkVersion` refuses an agent's change without a version.
- **An agent's refused write is kept as a rejected change set without its idempotency key**, so the audit shows it and a retry with the same key runs again (today's MCP contract: with an error nothing is written).
- **Weigh-ins written by an agent name the manual data source**: the spec's `data_sources` has an `agent` kind, but no row is made for each agent yet and `data_sources` is never deleted.
- **`list_changes` lists agents' change sets only** (as today): the app's own changes are the phone's undo, not an agent's history.
- **Handlers' versions are resolved after the writes** (`tx.newVersion()` marks where the output names a version; the runner fills in the root's stored version), so a no-op edit answers with the version the document still has.
- **`Tx.put` and `Tx.insertIfAbsent` are async** (they may read the rows the diff starts from); `tx.seq()` takes the command's change number when a row must name it (a workout saved as a template names the template's new version).
- **Fractional positions are reassigned greedily** (`assignPositions`): kept rows keep their key while they stay in order, new and moved rows get keys between their neighbours.
- **The writer clears a set's values before its instance's metric mask changes**: an update of `workout_sets`/`template_sets` that nulls `m_*` columns goes first, because the mask cascades to the sets and a value for an undeclared column is refused.
- **Exercise aliases and muscles are sorted on read** (vocabulary order for categories and equipment), since rows have no order of their own.
- **Profile units are always present** (`unit_system` defaults to metric), so onboarding's "units" step can't be told apart from a fresh profile on the server. The phone keeps that step (stage 3).
- **The phone's onboarding writes go through commands**: `PATCH /me/profile` is gone (`update_profile`, `set_username`, `complete_onboarding`, `log_weight`); `GET /me` reads the rows and the latest weigh-in. `PATCH /v1/social/me` is gone too (`update_privacy`), and push tokens moved to `POST /v1/devices/push-token`.
- **The jobs worker also handles `notify` and `push` jobs** (create-and-push one notification; push notification ids). `catalog_report` jobs are logged and closed until food reports exist (phase 2).
- **The phone engine (stage 3a)** departs from §5–§6 where the spec left a gap:
  - **No `assets/catalog.db` file.** The bundled catalogue is the release the app already bundles (the generated catalogue snapshot and vectors), turned into release rows on first launch by the shared `exerciseAggregate.toRows`, the same rows the seed writes, and applied to `catalog.db` through the same path as a server delta. A binary asset would need its own build step and asset pipeline for the same rows. A bundled retired exercise carries archive time 1970-01-01 (the server stamps the seed's run time, which the bundle can't know).
  - **Catalogue revisions and the device id live in `cat._meta`**, not the user's `_meta`: `catalog.db` is device-wide and shared by accounts, so its release number is too.
  - **Engine tables beyond §6.3:** `_pending.result` (a push's answer kept until a pull acknowledges the mutation); `_changes` and `_undo.cols/after` (the phone's own change log, so Undo of an app change works after its acknowledgement too, kept 90 days as the server keeps app change sets); `_authors` (who last changed each root from elsewhere, so an editor tells another writer's change from the echo of its own save, since every save bumps the version).
  - **A pull acknowledges only mutations whose push answer arrived.** A mutation the server took but whose answer was lost stays queued until the next push gets its stored outcome as a duplicate, so a refusal is never acknowledged unseen.
  - **"Waiting on sync" also covers a preview removed by a cascade** (the parent went in the same page), not only rows `foreign_key_check` finds; such a command goes back to `sent` (never `queued`: what was sent is never merged into) when its preview shows again.
  - **Pushes are split by base cursor**, so each mutation's `overwrote` notices compare against the cursor it was made at (the protocol has one `baseSeq` per request).
  - **A push refused as a whole (5xx, a gap) still pulls**; offline, neither runs. A snapshot fetches the catalogue first, as a page does.
  - **Coalescing** merges into the newest unsent mutation with the same key and group only when the new command only updates rows and no later pending command wrote them, so merging never reorders writes.
  - **Live marks name rows, not document paths:** `LiveMark field={{ tbl, key?, col? }}`, `AgentRow`/`AgentField`/`AgentAdding` take the root table, and `useLiveDraft` compares the base with the last foreign version. A root's `version` column is left out of a change's columns.
  - **The server's pull ordered change numbers as text** (`seq::text as seq … order by seq`: 10 before 9), so a page could end at 9 with the cursor at the head and skip the rest. Fixed (order by the number) and covered by a protocol test; the convergence property found it.
  - The phone's retry after a failed sync keeps ADR 0008's backoff (5 s doubling to 15 minutes).
- **The app on the engine (stage 3b)** departs where the spec left a gap or today's behaviour needed it:
  - **Commands the spec didn't list, all app-only:** `replace_workout_exercise` and `replace_template_exercise` (a swap keeps the instance, its set ids, links, notes and rests; values start from the new exercise), `restore_template` (renamed "Push 2" on a clash), `restore_routine`, `restore_exercise` (an editor's "keep mine" over a delete brings it back under the same id). `add_template_exercise` and `add_template_set` take the draft's own ids and content, so a Save is the draft row for row. `save_workout_as_template` and `update_template_from_workout` take the phone's plan (skipped sets too, as the recap compares) and answer which template row each exercise and set became, so the in-memory plan is re-keyed and offers no second update; `save_workout_as_template` takes `link`. `create_exercise`/`update_exercise` take `categories` (the form sets them).
  - **`add_*_set` with no set before it** (the first set, or one at the top) starts with every value column empty, as the phone always did; before, the insert lacked the value columns and was refused. `nextSetType` makes a set after a warm-up or cool-down a working set, as before.
  - **`update_routine` from the app re-points a running workout** whose routine plan moved (today's workout under the new plan, or none), as the phone did; agents can't touch a running workout.
  - **`routineEdits` sends only the form's fields**: a routine's history, plan start and times are the handler's.
  - **Phone handlers read only the library rows they need** (`libraryFor`), never the whole catalogue, and child grouping is by map: finish, start and add stay O(their exercises).
  - **A set-type row is deleted after the sets that used it move off it** in the same command (a swap), since the server's FK is not deferrable.
  - **`finished_rev`** (a phone-only counter bumped by triggers when a finished workout or its rows change) gates history, stats, calendars, records and reminders, so a running workout's ticks re-render none of them. `useLocal` takes that gate.
  - **Typed values, notes and the name are sent when typing pauses (500 ms)** or before the next action, one command per field; the name shows as typed at once. Each landed command re-reads the running workout once (structural sharing keeps unchanged rows' objects, so only the changed card renders).
  - **Undo of an agent's change** is queued unpreviewed (`engine.queue`), since the phone's log doesn't hold it; Try again of such a refusal queues it the same way.
  - **Editors' saves are several commands in one group**: Undo takes the whole save back; a refusal of one part lists that part under "Couldn't sync". The name-taken prompt stays in the template editor.
  - **"Couldn't sync"** is a list under the calendar on Home (command title, the server's reason, Try again and Discard); "N waiting to sync" re-renders on its own.
  - **The finish notice** (24-hour rule) is said in the phone's words on the recap right after finishing; the command's message keeps the exact end time for agents.
  - **Meaning search reads shipped vectors from `cat.exercise_search_vectors`** (bundled and sent with changed rows), not from the bundled pack, which keeps only the agreement probes.
  - **The notification permission ask and the onboarding units step** are phone-only markers in `drafts`.
  - **If two devices each run a workout**, the phone shows the newest.

- **Stage 3c** (regressions of 3b against the app before the relational model, and account data):
  - **A workout starts on the frame it is tapped** (ADR 0003): `start_workout`'s workout is the pure shared `startedWorkout`; the phone builds it from its mirror with the ids the command will make (`engine.run` takes a caller-minted `changeId`, new rows are `commandUuid(changeId, n)`), so the screen renders the plan at once and the stored rows keep every object.
  - **The template offer's "you also edited this template"** counts this phone's own edits since the start, synced or not (`engine.changedHereSince` over the phone's change log), and another writer's version past the start's.
  - **Live medals use finish_workout's body weights** (`weighInQuery`: the latest weigh-in at or before the start; the latest for workouts with none), read from `weigh_ins` by the live store; profiles hold no body weight, and the profile feed is gone.
  - **Account deletion is a REST route** (`POST /v1/account/delete`), not a change-set command: `app.delete_account` deletes the change sets themselves, and the Auth user's deletion follows the commit. A deleted account's devices learn it from sync (401 `account_deleted` when `app.accounts` has no row), since tokens are verified locally until they expire.
  - **The export zip is stored, not deflated**, written by `lib/zip.ts` (no new dependency); body photos are downloaded from the private bucket (the phone keeps no copies yet).
  - **Two devices each running a workout** is a consequence of the running workout being synced rows (decision 21); the phone shows the newest.

- **Review round 1** (fixes found by two reviewers before the first push; each replaces the text above where they differ):
  - **Undo (spec §8) checks more than the rows the change wrote.** Before it deletes a row the change created, it refuses (`conflict`) when a row written by another change refers to it through a cascading or no-action foreign key: a unit added under an agent's exercise preference, a template using an agent's own exercise. A later child insert changes its root only by a version bump (`system_only`), which the row check skips, so the delete used to cascade the other change's rows away. Each group member is checked from its own change number, skipping only the group's own change sets. A group larger than `UNDO_GROUP_MAX` (1000) is refused rather than undone in part.
  - **Undo past the log horizon trusts the stored rows.** Retention thins the log (app change sets go at 90 days, agents' stay 2 years), so a change older than `sync.state.min_seq` (`Tx.logHorizon`) may have later edits the log no longer holds. There a row the change inserted or updated must still exist with no later change number, and a row it deleted (which leaves nothing to compare) is refused. The phone's log holds only its own changes and drops them oldest first, so its horizon is 0.

## Data limits (owner's answers O5/O6): enforced in the baseline, generated into the shared row codecs, one source
| Limit | Where | Why |
|---|---|---|
| reps whole, 0–1000 | `METRICS.reps` (max, integer) → `workout_sets`/`template_sets` CHECK and the set value schema | no human set exceeds 1000 reps; fractions are typos |
| load and added load ≤ 2000 kg | `METRICS` → CHECK | above every lift on record with margin; catches unit slips (g for kg) |
| distance ≤ 1,000,000 m | `METRICS` → CHECK | 1000 km covers ultra events; more is a unit slip |
| set duration ≤ 86,400 s | `METRICS` → CHECK | one set can't outlast a day |
| every set value finite and ≥ 0 | `METRICS` → CHECK (`< 'Infinity'`) | as before |
| a workout lasts ≤ 24 h, `ended_at ≥ started_at` | `workouts__ended_at__24h`; finish ends a longer one at its last done set (or start + 24 h) with notice `ended_at_last_set` | a forgotten running workout would distort duration and weekly stats |
| a set's done time lies within its workout (running: start to start + 24 h) | constraint trigger `workout_sets__done_at__within` (every writer, O5) | a set done outside its session is a clock or edit error |
| heart rate 20–250 bpm, HRV 1–500 ms, SpO2 50–100 %, breathing 4–60 /min | `sleep_session_vitals__value__range` | physiological bounds; beyond them is a sensor fault |
| body fat 2–75 % | `body_fat_readings.fraction` | essential fat to the measurable maximum |
| steps 0–200,000 a day | `step_counts.steps` | beyond any recorded day |
| water ≤ 5 l an entry | `water_entries.volume_m3 ≤ 0.005` | one drink, not a day's total |
| weight 20–400 kg, rested/quality 1–5 | as lifestyle.md | unchanged |
