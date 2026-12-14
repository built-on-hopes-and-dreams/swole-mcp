# 0021 — Exercise library: versioned catalogue, own exercises, on-device search and stats

**Date:** 2026-12-14 · **Status:** accepted · Builds on 0008 (local-first data)

## Decision
- **One exercise shape, two owners.** `exerciseSchema` (shared) is the whole exercise as one document: muscles with shares inline, categories, equipment, movement pattern, metrics, set types, defaults. Catalogue rows and the user's own exercises store that doc as `jsonb`, so a fork later is a copy of a doc. No `exercise_muscles` child table: nothing queries muscles across exercises on the server, and the phone needs the whole doc anyway.
- **Server tables** (`supabase/migrations/20261214072621_exercise_library.sql`): `exercises` (catalogue: `owner_id` null, readable by every signed-in user, written only by seeds; own: `owner_id` = user, RLS to the owner), `workouts`, `exercise_prefs` (favourite + note per user and exercise, catalogue or own). `sync_push` / `sync_pull` / `catalog_pull` SQL functions do the work; the API validates and forwards.
- **Catalogue versions.** `scripts/catalog/build.ts` turns `data/exercises/exercises.json` into catalogue version N: a seed file per version (`supabase/seeds/exercises-v<N>.sql`; `db push --include-seed` never re-runs a seed file it has applied, so a new version needs a new file), a snapshot bundled in the app (`catalog-snapshot.json`) and `catalog-version.json`. Each row carries `rev` = the version that last changed it; removed rows stay as tombstones. `npm test` fails when the generated files are out of date (`catalog:check`).
- **On the phone, the catalogue lives in the user's own SQLite** (tables `catalog_rows` + `meta`), next to their workouts, because `UserScope` is the only thing that opens storage (0008). The app starts from the bundled snapshot and asks `GET /exercises?since=<version>` for rows changed since; those rows overlay the snapshot. An app update with a newer snapshot clears the overlay.
- **Own exercises, favourites and workouts sync both ways.** Push through the outbox (0008); pull with `GET /sync/pull?cursor=` (keyset on `changed_at`, set by trigger, with a 30 s settle window so a slow transaction is never skipped). Last write wins by `updatedAt` on the server and on the phone.
- **Stats are a cache that can't go stale.** `exercise_stats` holds one summary per exercise (sessions, sets, volume, best, sparkline points). Two guards rebuild a row: SQLite triggers on `workouts` mark the exercises a workout insert/update/delete touches (`stats_dirty`), and each row stores a fingerprint of the facts it was computed from (metrics, body fraction, body mass); a changed fingerprint means rebuild. So a catalogue update, an edit on this phone, an edit pulled from another phone and a body-mass change all lead to the same numbers as a full rebuild (tested in `library.test.ts`, every route). Rebuild happens when stats are read, never on the write path.
- **Search, layer 1, is plain code on the phone** (`features/exercises/search.ts`): the query is read as intents (gym words → muscle group, equipment, type; phrases → movement pattern) plus leftover words matched against names and aliases; favourites, history and "replacing X" lift results. It is instant, offline and tested against the real catalogue. It sits behind an `ExerciseRanker` interface.

## Later (not built here)
- Layer 2, meaning-based search (small on-device embedding model), and layer 3, a small on-device language model that turns a sentence into filters and fills short forms. Both need native modules (react-native-executorch), so they come as their own verified native change.
- Image mirroring to Supabase Storage. Friends opening each other's exercises; forking.

## Why not
- A device-wide catalogue database: a second storage owner outside `UserScope`, and the overlay is small.
- Re-seeding with `db reset` or a one-off loader script: seeds would have to be idempotent upserts run by hand; the versioned seed runs in the normal `db push` of every deploy.
- Recomputing stats on every read of the list: ~900 exercises × history on each render; the cache plus guards gives the same answer cheaply.
