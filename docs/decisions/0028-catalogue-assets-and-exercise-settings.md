# 0028 — Catalogue photos, shipped search vectors, per-exercise settings, replacement links

**Date:** 2026-12-15 · **Status:** proposed (branch claude/smart-search, not merged; edited in place until you accept it) · Builds the design doc's "Exercises" and "Search" items left after 0021, 0022 and 0027

## Decision
- **Photos in Supabase Storage.** A catalogue exercise carries `imagePath` (`<id>.<ext>`), not a hotlinked URL. The public bucket `exercise-images` (migration `20261215012640`, 2 MB, jpeg/png/webp, no upload policy) holds them; the phone builds `<supabase url>/storage/v1/object/public/exercise-images/<path>` (`features/exercises/images.ts`). `npm run catalog:images` copies photos the bucket lacks from their source (`imageUrl` in `data/exercises/exercises.json`): `npm run dev` runs it on the local stack (Storage API, local secret key from `supabase status`; a failure only warns), `npm run deploy` runs it with `--remote` (CLI login, one `storage cp` per file, then lists the bucket again to check).
- **Search vectors shipped by the server.** `npm run catalog:vectors` writes `catalog-vectors.json` and a seed `supabase/seeds/exercises-v<N>.vectors-<sha8>.sql`, which sorts after `exercises-v<N>.sql` and fills `exercises.search_vector` (catalogue rows only, by a check constraint). `catalog_pull` sends it with each changed row; the phone keeps it only when its model id and text hash match what it would embed, so a catalogue row changed after install is found by meaning without embedding on the phone. `npm run catalog:check` fails when the vectors are stale, for another version, missing their seed, or the seed was edited.
- **Per-exercise settings.** `exercise_prefs` holds a unit per column (only real choices: `unitChoicesFor`) and a default rest, beside favourite and the pinned note (design doc). They are copied into the plan when the exercise is added or swapped in (column units into `display`, rest onto each new set; on a swap a set keeps a rest it already had), so changing a setting never rewrites a logged workout. The pinned note shows on the workout card. Settings are edited under About > Your settings, and by agents through `get_exercise` / `set_exercise_preference`. The MCP plan builder does not apply them itself: the agent reads them and decides.
- **Replacement links.** `data/exercises/replacements.json` maps a retired catalogue id to a current one (checked at build). The retired row keeps its doc with `replacedBy`; the exercise screen shows "Replaced by …". Old workouts and templates keep the id they used.

## Why
- Hotlinked photos depended on a third-party host (and failed behind TLS-intercepting antivirus); a bucket on our own project is cached by Storage's CDN and can hold our own photos later.
- Vectors that ship with the version they were made for keep meaning search right after a catalogue change without a phone-side re-embed.
- Copying settings at add time keeps history exact and the logic in one place (`planEdits.exerciseFromCatalog`).

## Consequences
- Catalogue v4 changed every row (`imagePath`), so every phone pulls the whole catalogue once. App builds older than this show no photo.
- A vector update doesn't change a row's `rev`; vectors must be made for, and deployed with, the catalogue version they belong to (the check enforces the version).
- Open, not built (needs a decision against the design doc or ADR 0021): a separate `exercise_muscles` table and a device-wide catalogue db (0021 keeps muscles in the doc and the catalogue per user db); descriptions loaded on first open (meaning search's text includes the description, so the phone needs it to check a vector).
