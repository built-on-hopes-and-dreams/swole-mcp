# Friends and sharing

**Status:** in progress (branch claude/friends)
**Owner area:** mobile | api | shared | db

## What
Private or public accounts, mutual friends by request, per-kind privacy audiences, search and profiles, sharing a set, exercise or workout, a friends feed with cheers and comments, tags, copy as template, compare, QR invites, a weekly leaderboard, reports with an admin queue, and friend pushes (S1 to S16).

## Where
- mobile: `apps/mobile/src/features/social/*`, `src/app/(app)/(main)/social/*`, feed in `src/app/(app)/(main)/(tabs)/network.tsx`
- api: `apps/api/src/social/*` (`/v1/social/*`, `/v1/admin/reports`)
- shared: `packages/shared/src/social.ts` (contracts, `viewerCopy`, `scopeCopy`, `recordsBoard`, `recordEvents`, `weeklyTotals`, `shareContentKey`)
- db: `supabase/migrations/20261215130000_social.sql`

## Decisions
- Copies are made at read time (ADR 0029); shares follow edits, deleting the workout removes its shares.
- Private by default; under 18 (or no birth date) is always private and found by exact username only. Who is a minor is the server's rule (`app.is_minor_on`); the phone reads it from `GET /v1/social/me` and never works it out.
- Copy as template adopts the friend's own exercises and creates the template in one `engine.runAll` group: all of it lands or none does.
- Body data is at most Friends; body-derived figures are hidden unless body data is visible. Birth date is never shown.
- Agents never read friends' data; `get_profile` shows your own settings read only.
- Limits live in `SOCIAL_LIMITS`; the SQL reads the same numbers through `public.social_limit(key)`, checked by a test.
- A profile opens with Back (`PageHeader`); the stack keeps one screen per person (`getId` by username). Your own shows who sees what as each audience's mark (globe, friends, lock) with its sections (`ShareStatus`), and previews as a friend or as the public (S7) from its corner menu via `?as=`; the API swaps in a stand-in viewer (ADR 0045).
- Feed posts are covers (`PostCover`: the recap's scoreboard, up to three catalogue exercise photos, the exercise names); tapping opens the post, which adds the muscles and every set (ADR 0045).
- A share is marked edited by comparing its `contentKey` with the workout now.
- The Network tab shows the unread count; long-press a finished set to share it; who sees a workout is chosen in the end-workout sheet (radio rows, ADR 0039, 0045) and on the recap.

## Gotchas
- Sheets render outside the QueryClient: pass data and callbacks in, run mutations in the screen.
- Push data carries `path` (what NotificationsHost opens), not a URL.
- Every notification queues its push as a job (`app.social_notify`); the jobs worker reads what is owed, sends it with no database transaction open, then marks it pushed; it retries with backoff when Expo fails (nothing marked), and marks the job dead after 12 attempts. Routes never push inline.
- Every `/v1/social/*` route reads and writes through the secret key: an empty `SUPABASE_SECRET_KEY` in `apps/api/.env` (local) or Render's environment (prod) makes them all return 500 "supabaseKey is required".
- `ADMIN_USER_IDS` (comma-separated) on the API decides who sees the report queue.
