# 0029 — Friends and sharing: read-time copies, one sync registry, library adopt, sign-out hooks

**Date:** 2026-12-15 · **Status:** proposed (branch claude/friends, not merged; edited in place until you accept it) · Builds the Claude Doc "Swole friends and sharing design" (S1 to S16)

## Decision
- **Read-time viewer copies, no `social_items` table.** What a friend or stranger sees of a workout is computed when they ask for it, by security-definer `social_*` SQL functions (granted to `service_role` only) that the API calls with the verified viewer id, then cut by the shared `viewerCopy` / `scopeCopy` (`packages/shared/src/social.ts`). The phone's share preview runs the same two functions, so the preview is what friends see. The design doc's filtered-copy table rebuilt on `/sync/push` is replaced.
- **Shares are a synced entity** (`share`, ADR 0008): a pointer to a workout, exercise instance or set with its own audience, caption and options. Because copies are made at read time, a share follows edits to its workout (an "edited" mark when the workout changed after the share) and goes away when the workout is deleted.
- **One registry for synced tables on the phone.** `data/pull.ts` maps every entity to its local table, key and extra columns (`OWN_TABLES`), so adding an entity is one entry, not another branch.
- **Library `put` and `adoptCustom`.** Saving an own exercise and adopting a friend's (S9 copy as template) share one write path; the copy gets a new id and never the friend's photo.
- **`beforeSignOut` hooks.** Sign-out runs registered tasks first (3 s cap, no recursion on a 401 inside one); the push token is removed from the server this way.
- **Agents (MCP)** never read friends' data or post. `get_profile` returns the user's own privacy settings, read only.

## Why
- A stored copy goes stale whenever privacy settings, friendships, blocks or the workout change; computing at read time makes every change take effect at once and removes a rebuild job. Feed pages are small (30), so the cost is bounded.
- One copy function for server and preview keeps "what friends see" in one place.

## Consequences
- Every social read goes through the API (`/v1/social/*`); the phone caches it with TanStack Query and shows skeletons, not local SQLite.
- Push needs Firebase (google-services.json, FCM key on EAS) and a native rebuild; QR, view-shot and sharing are native modules too.
- Achievements show an empty list until the achievements feature exists.
