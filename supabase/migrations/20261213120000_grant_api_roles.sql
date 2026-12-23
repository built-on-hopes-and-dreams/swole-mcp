-- Explicit Data API grants (docs/decisions/0012-explicit-db-grants.md).
-- Supabase no longer grants new public tables to anon/authenticated/service_role automatically
-- (https://supabase.com/changelog/45329): new projects since May 30 2026, every project from Oct 30 2026.
-- 20261213100136_grant_profiles.sql was committed empty, so production needed these by hand.
-- Grants are idempotent: safe on a project where they were already run manually.
--
-- Rule: every `create table` in a migration is followed by its own grants and `enable row level security`.
-- apps/api/src/db/migrations.test.ts fails the build when a table has no grant or no RLS.

grant usage on schema public to authenticated, service_role;

-- profiles: the API reads/updates as the user (RLS: own row only). Rows are created by the
-- signup trigger (security definer), so users never insert or delete directly.
grant select, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles to service_role;
