# 0029 — Friends and sharing: read-time copies, one sync registry, library adopt, sign-out hooks

**Date:** 2026-12-15 · **Status:** proposed (branch claude/friends, not merged; edited in place until you accept it) · Builds the Claude Doc "Swole friends and sharing design" (S1 to S16) · Audience rule amended by 0050

## Decision
- **Read-time viewer copies, no `social_items` table.** What a friend or stranger sees of a workout is computed when they ask for it, by security-definer `social_*` SQL functions (granted to `service_role` only) that the API calls with the verified viewer id, then cut by the shared `viewerCopy` / `scopeCopy` (`packages/shared/src/social.ts`). The phone's share preview runs the same two functions, so the preview is what friends see. The design doc's filtered-copy table rebuilt on `/sync/push` is replaced.
- **Shares are a synced entity** (`share`, ADR 0008): a pointer to a workout, exercise instance or set with its own audience, caption and options. Because copies are made at read time, a share follows edits to its workout (an "edited" mark when what the share shows changed: the share stores `shareContentKey` of the part it shows when made, and the API compares it with that part now, so audience, tags and parts the share leaves out don't count) and goes away when the workout is deleted.
- **One registry for synced tables on the phone.** `data/pull.ts` maps every entity to its local table, key and extra columns (`OWN_TABLES`), so adding an entity is one entry, not another branch.
- **Library `put` and `adoptCustom`.** Saving an own exercise and adopting a friend's (S9 copy as template) share one write path; the copy gets a new id and never the friend's photo.
- **`beforeSignOut` hooks.** Sign-out runs registered tasks first (3 s cap, no recursion on a 401 inside one); the push token is removed from the server this way.
- **Limits in one place, read by SQL too.** `SOCIAL_LIMITS` is the source; `public.social_limit(key)` holds the numbers the SQL enforces, and a test fails when the two differ. Limits only the API uses (admin page, stats weeks, search length) live only in `SOCIAL_LIMITS`.
- **See as friend or public (S7) through stand-in viewers.** `social_preview_friend()` returns a fixed id that `social_tier` reads as a friend; the all-zero id is a stranger. The API swaps one in for `?as=` only on the caller's own profile, so the preview runs the same rule as everyone else. `social_reader` makes the stand-in friend a friend of the previewed profile only: workouts others tagged you in are read as a stranger would. Both ids live in `PREVIEW_VIEWER` too, checked by a test.
- **One meaning of Only me outside the workout itself.** `social_kept_private(doc)` is a workout set to Only me by hand: it stays out of PRs, stats and the leaderboard. Only me through the account default hides the workout card only, since records, stats and the leaderboard have their own audiences.
- **Push owed vs. pushed.** A notification keeps `pushed_at` (last push) and `push_due` (the latest event owes one). Cheers and comments on one post get one push per `pushGroupMinutes`, counting earlier pushes and allowing one per batch.
- **Medals without numbers.** A body-derived figure the viewer may not see keeps its medal with `value: null` instead of disappearing.
- **Agents (MCP)** never read friends' data or post. `get_profile` returns the user's own privacy settings, read only.

## Why
- A stored copy goes stale whenever privacy settings, friendships, blocks or the workout change; computing at read time makes every change take effect at once and removes a rebuild job. Feed pages are small (30), so the cost is bounded.
- One copy function for server and preview keeps "what friends see" in one place.

## Consequences
- Every social read goes through the API (`/v1/social/*`); the phone caches it with TanStack Query and shows skeletons, not local SQLite.
- Push needs Firebase (google-services.json, FCM key on EAS) and a native rebuild; QR, view-shot and sharing are native modules too.
- Achievements show an empty list until the achievements feature exists.
