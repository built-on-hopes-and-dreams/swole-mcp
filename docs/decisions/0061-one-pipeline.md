# 0061 — Every deploy is a merge to main; the old app's tables are set aside by a migration

**Date:** 2026-12-23 · **Status:** accepted (owner: "Nothing is supposed to be manual. Everything will be via CI/CD") · Replaces 0005's change detection and the hand-run cutover of 0047

## Context
The move to the relational schema had squashed the 12 old migrations into a baseline. The hosted database's history then no longer matched the repo, so a plain `db push` stopped, and a hand-run script had to back up, drop the old tables, repair the history, make the API's password and print a line to paste into Render. The owner asked why any of it was manual, and whether the old tables had to go at all. They didn't: the new schema lives in `app`.

## Decision
- **History is never rewritten.** The 12 old migrations are back, `20261219000000_archive_old_app.sql` moves the old app's objects to `old_app`, and the baseline follows. The hosted database and a new one take the same path with `supabase db push`. From the first deploy on, no applied migration or seed's meaning is edited; a change is a new migration.
- **What the archive migration removes**, because the baseline makes its own: the sign-up trigger on `auth.users` with `public.handle_new_user()`, the eight `avatars` storage policies and the realtime policy `live: own user topic only`. Everything else is moved, its triggers off, its foreign keys to `auth.users` on, so account deletion still reaches the old rows. It counts every table before and after and undoes itself on a difference.
- **Steps are states, not events.** A step asks the service what it has (migration history, Render's live commit and variables, Expo's builds, the photo bucket) and does what is missing. No list of changed files from the last push: that forgot work when a run failed.
- **Settings come from one file each**: `render.yaml`, `supabase/config.toml`. Keys only from the CI's secret store, given to a step, never to `npm ci`.
- **The API's database password is nobody's to know**: made by the pipeline when Render's doesn't work, kept only there. A network fault never causes a new one.

## Consequences
- A local database made from the old squashed baseline needs one `npm run db:reset`.
- The user's data export (ADR 0057) doesn't list `old_app`.
- `database-backups` holds the backup of the old database, and one from before each later migration that rewrites stored data (0073), until the owner deletes them.
- Supabase's CLI makes the dump in a container, so the runner needs Docker (GitHub's has it).
