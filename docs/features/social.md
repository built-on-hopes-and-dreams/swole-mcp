# Friends and sharing

**Status:** live since app build 11 (not built: what goes in Achievements, own photos on posts, a feed that updates by itself)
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
- A profile opens with Back (the glass header); the stack keeps one screen per person (`getId` by username). Your own shows who sees what as each audience's mark (globe, friends, lock) with its sections (`ShareStatus`), and previews as a friend or as the public (S7) from its corner menu via `?as=`; the API swaps in a stand-in viewer (ADR 0045).
- Network (ADR 0076): search, the heart and the QR code in one row, this week's board (`WeekCard`), then the feed. The heart opens `/social/activity`: requests to answer, what friends did, requests you sent.
- A post in a list leads with its workout's name, its figures in one small row and the exercise names (`COVER_IN_FEED`); opened it has the recap's scoreboard (`COVER_OPENED`), the muscles and every set (ADR 0045).
- The library's exercise photos never show in a post: a photo there reads as the person's own (the user, 2026-12-27).
- A post carries its workout's own photos and videos (`FeedItem.media`, ADR 0088): one as wide as the post, several side by side.
- A share is marked edited by comparing its `contentKey` with the workout now.
- The heart and the Network tab show one count (`waitingCount`): requests until answered, the rest until read; long-press a finished set to share it; who sees a workout is chosen in the end-workout sheet (radio rows, ADR 0039, 0045) and on the recap.

- Requests, friendships and what friends did reach an open app by the live `social` event, sent by database triggers (ADR 0105).
- An invite is a page on our address, `/u/<username>` (`apps/api/src/invite/*`, ADR 0111): it opens the profile in Swole or gets the app, and says nothing about the account. Where Swole is installed Android opens the link in it with no page between (ADR 0116). The QR code still holds `swole://u/<username>`.

## Gotchas
- Links' address is `INVITE_SITE` (shared `social.ts`); null is the API's own. Moving to a domain is that one line, with the domain pointed at the API: links shared before are sent on, so the API's address has to stay up.
- Sheets render outside the QueryClient: pass data and callbacks in, run mutations in the screen.
- Push data carries `path` (what NotificationsHost opens), not a URL.
- The phone's push token: `mobile/src/features/social/pushRegistration.ts` sends it to `PUSH_TOKEN_PATH` (shared `sync.ts`, the one place both sides take the address from) after the sync that registers the phone, again on a new connection, when the app comes to the front, when notifications are allowed and after a failure, until it was taken, and null before a sign-out. Until Dec 30 the app called an address the server had dropped with the relational model (ADR 0047), so no phone was registered. Whether Google then delivers rests on the Firebase key kept at Expo (docs/ci-cd.md): the deploy says whether it is there, and the API's log says what became of each push, from its receipt (ADR 0105).
- Every notification queues its push as a job (`app.social_notify`); the jobs worker reads what is owed, sends it with no database transaction open, then marks it pushed; it retries with backoff when Expo fails (nothing marked), and marks the job dead after 12 attempts. Routes never push inline.
- `ADMIN_USER_IDS` (comma-separated) on the API decides who sees the report queue.
