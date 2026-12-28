# 0079 — An update carries the phone's rows over; opening the app never needs the server

**Date:** 2026-12-26 · **Status:** accepted; how rows move and what happens when they can't: superseded by 0089 · **Supersedes:** the no-migration rule for the phone's mirror (sync.md, build spec §6.1) · **Changes:** 0073 (the update to build 12)

## Context
"offline only app and firsy thing i see after dowlading it" (the user, with "Can't reach Swole." on build 12's first screen). The update changed the
mirror's tables, and a changed mirror was dropped and downloaded again; the gate also waited for `/me`, whose cached answer the update discarded
(`API_CONTRACT_VERSION`). So the first open after an update needed the server, which sleeps when idle, and one failed call put up a wall that blamed the connection.
The phone check started from an empty phone, so no test ever updated one.

## Decision
- **The phone moves its own rows** (`data/carry.ts`). `prepareUserDb` renames the old mirror's tables aside, a step per reshaped table turns them into today's, and every other
  table goes over by the columns both versions have. The next sync takes the server's rows in one swap (`_meta.carried`), after what was unsent has been sent.
- **The gate reads the phone only**: the profile row. The email is the sign-in's, "since" is the profile's; the app no longer calls `/me` (the endpoint stays for build 12 and earlier).
- **A first load is patient with a waking server**: silence and 5xx keep the skeleton for as long as one server call may take, with syncs tried again behind it.
  Then, or at once when waiting can't help, the screen names what is wrong: offline, no answer, refused, or the phone's own storage.
- If the rows can't be moved (a full phone), the mirror starts empty and the queue is kept: an app that opens and syncs beats one that doesn't open.
- **Changing the mirror means**: a step in `carry.ts` when a table is renamed or reshaped, a phone file of the released version in `apps/mobile/test/fixtures`, and both tests on it
  (`carry.test.ts`; `scripts/device/update.mjs`, offline on the emulator). The engine's own tables may not change without a step of their own: a test pins their layout.

## Consequences
- The height carried from build 11 has an id only this phone knows; correcting it before the first sync is refused and listed under "Couldn't sync".
- While an update's rows are on the screen and the server refuses to take the unsent changes, nothing newer is pulled: it would hide them.
- A phone that build 12 already emptied, and a new phone, still need the internet once.
