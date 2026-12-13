# 0012 — Every table's grants live in its migration

**Date:** 2026-12-13 · **Status:** accepted

## Context
Supabase stopped granting new `public` tables to `anon`, `authenticated` and `service_role` automatically (default for new projects since 2026-05-30, all projects from 2026-10-30). Our `profiles` migration relied on the old default, and the follow-up grant migration was committed empty, so production needed grants run by hand in the SQL editor.

## Decision
- Every `create table` migration also has, in the same or a later migration: `enable row level security`, and explicit `grant`s to `authenticated` (what RLS lets users do) and `service_role` (the API). `anon` gets nothing unless a feature needs it.
- `apps/api/src/db/migrations.test.ts` fails the build when a table lacks RLS or either grant, or when a migration file is empty.
- Grants are idempotent, so applying them where someone already ran them by hand is safe.

## Consequences
- No manual steps in the Supabase dashboard. If one is ever needed, it becomes a migration the same day.
