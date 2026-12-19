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
