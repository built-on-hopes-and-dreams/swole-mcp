# Friends and sharing

**Status:** in progress (branch claude/friends)
**Owner area:** mobile | api | shared | db

## What
Private or public accounts, mutual friends by request, per-kind privacy audiences, search and profiles, sharing a set, exercise or workout, a friends feed with cheers and comments, tags, copy as template, compare, QR invites, a weekly leaderboard, reports with an admin queue, and friend pushes (S1 to S16).

## Where
- mobile: `apps/mobile/src/features/social/*`, `src/app/(app)/(main)/social/*`, feed in `src/app/(app)/(main)/(tabs)/network.tsx`
- api: `apps/api/src/social/*` (`/v1/social/*`, `/v1/admin/reports`)
- shared: `packages/shared/src/social.ts` (contracts, `viewerCopy`, `scopeCopy`, `recordsBoard`, `weeklyTotals`)
- db: `supabase/migrations/20261215130000_social.sql`

## Decisions
- Copies are made at read time (ADR 0029); shares follow edits, deleting the workout removes its shares.
- Private by default; under 18 (or no birth date) is always private and found by exact username only.
- Body data is at most Friends; body-derived figures are hidden unless body data is visible. Birth date is never shown.
- Agents never read friends' data; `get_profile` shows your own settings read only.
- Limits live in `SOCIAL_LIMITS`.

## Gotchas
- Sheets render outside the QueryClient: pass data and callbacks in, run mutations in the screen.
- Push data carries `path` (what NotificationsHost opens), not a URL.
- `ADMIN_USER_IDS` (comma-separated) on the API decides who sees the report queue.
