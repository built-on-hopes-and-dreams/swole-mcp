# 0089 — An update changes the phone's file where it stands; there is no way to an empty one

**Date:** 2026-12-28 · **Status:** accepted · **Supersedes:** in 0079, how the rows are carried over and the empty start when that fails. The gate and the patient first load stay as 0079 has them.

## Context
"BUT IT WAS OFFLIME FIRST APP WHY IS THIS HAPPENING" (the user, on "Getting your data from Swole" after the update from build 12 to 13).
0079 renamed every table aside, made all of them again and copied every row, on any change of the mirror, even one that only added a table. When that
failed for any reason it started an empty mirror and downloaded everything. So an update could still leave an offline-first app with nothing to show, with
one log line nobody reads. The released build 13 does exactly that to a build 12 file on a phone short of space (the unsent changes stay in the queue).
What failed on the user's phone isn't known: their file never left it.

## Decision
- **The file is changed in place** (`data/upgrade.ts`): the definitions in the
  file are compared with today's. A table that is the same is not touched, a new one is added, and only a changed one is written anew from its old rows.
  Build 12 to 13 is one new table and three indexes.
- **One transaction, and no other road.** A full phone, an app killed half-way or a fault in a step leaves the file as it was. The app then says what is wrong
  ("Your phone is full.", or the error) with Try again, and never opens empty. The next version of the app can still read the file. This is what Android's Room does (https://developer.android.com/training/data-storage/room/migrating-db-versions)
  unless a destructive fallback is asked for.
- No row is left out to make the rest fit: a row today's checks refuse, one whose parent the update would take away, or rows of a table nobody says where to put stop the update the same way.
  A file is refused too when its engine tables (`_pending` and the rest) are ones this version doesn't know;
  that used to start the file over and lose the unsent changes.
- What is noted about each change (`_shadow`, `_pending_writes`, `_undo`, `_changes`) stays when no table took a new shape, so Undo works across an update. When one did, it goes, as before.
- The next sync still takes a snapshot (`_meta.resync`): the older app passed over the server's rows of a table it didn't have.
- **Changing the mirror means**: nothing more for a new table, or a new column with a default; a step in `upgrade.ts` for a renamed, reshaped or dropped table, and for a new check that rows from before may not pass. Either way a phone file of
  each released version in `apps/mobile/test/fixtures`, and `upgrade.test.ts` over them: every statement failing in turn, a file with no room to grow, the file as a kill after each write leaves it.

## Consequences
- An app that can't change its file doesn't open until it can. That is honest: the data is there, and an empty app hid that.
- The screen "Getting your data" is left for a new phone, a new sign-in or an account whose data left the phone.
