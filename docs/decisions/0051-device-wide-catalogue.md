# 0051 — The catalogue lives in a device-wide `catalog.db`

**Date:** 2026-12-19 · **Status:** accepted (branch claude/relational-schema; built in stages) · **Departs from:** 0008's "user data only through UserScope", for read-only shared data · **Builds on:** 0021, 0047

## Decision
- Catalogue rows (exercises and their children and search vectors; foods once phase 2 seeds them) are owned by the catalogue account on the server and written only by seeds run as the migration owner. They are not change-logged.
- Each release has a row in `app.catalog_releases(domain, rev)`; every catalogue row changed by a release gets `catalog_rev = rev`. Old food revisions are never deleted.
- `GET /v1/catalog/:domain?since=<rev>` returns every catalogue row of that domain's tables changed after `since`, and the newest rev.
- The phone keeps one `catalog.db` per device, copied on first launch from the bundled pack, updated by release deltas, and attached read-only to each user's database (`ATTACH … AS cat`). Features read it and never write it.
- A pull page that references a newer catalogue rev makes the engine fetch the catalogue first, so an entry against a fresh revision never shows without its values.
- A retired catalogue exercise keeps its row, archived, with `replaced_by_id` from `data/exercises/replacements.json`.

## Why
Catalogue references can't be foreign keys on the phone, and the catalogue is the same for every account on one phone (lifestyle 2.5).
