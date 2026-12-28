# 0072 — Only the sign-in server ends a sign-in

**Date:** 2026-12-25 · **Status:** accepted · **Changes:** 0006 (an API 401 no longer signs out)

## Context
"I'm getting randomly logged out after logging in and leaving the app for few hours and reopening the app" (user, app build 11, Google, Android).
The screen can't say which fault it was, and the server's logs weren't at hand. Reading and testing found that each of these signed the user out,
with a sign-in that was still good:
- **An API that couldn't tell.** The server checks tokens against keys it fetches from Supabase. When that fetch failed (likeliest just after it wakes
  from hours of quiet, with no keys kept), it answered 401, and the app signed out on any 401.
- **No answer taken for a refusal.** supabase-js deletes the session on any answer to a renewal below 500: a rate limit, a proxy's page.
- **The secure store.** Android's `KeyStore.containsAlias` answers false for any failure, not only for a missing key, and expo-secure-store then deletes
  what it was asked to read. The app also took a read that threw for "nobody is signed in".

## Decision
- **Only Supabase Auth ends a session**, by refusing to renew it for a reason that is about the session (a list of its error codes, `auth/verdict.ts`). Everything else is no answer: the user
  stays, works on the phone's data, and syncs later. supabase-js gets such answers as a 503, which it retries. The user's own sign-out and a deleted
  account (0058) are the only other ways out.
- **An API 401 is about the token**: `api/request.ts` asks for a new one and makes the call once more. A 401 after that is an error like any other.
- **The API answers 503 `sign_in_unchecked` when it can't check** (`KeysUnavailable`), after one more try at the keys. 401 is for a token it did judge.
- **Who is signed in is kept apart from the tokens** (`auth/sessionStore.ts`): id and email, or "signed out", in plain app storage (the user's data beside it says more),
  the tokens in the secure store under two keys of their own. When the first is empty while someone is signed in, the second is read only once the store has
  shown on a throwaway value that it works, and the newer one wins. A store that can't be read is an error, like being offline; only a working store that
  can give neither copy means the session is gone.
  - Rejected: patching expo-secure-store (it ships prebuilt, so a patch would mean building it from source); tokens in plain storage.

- **A new connection renews the sign-in** (Dec 28, `auth/renewal.ts`). For 60 s after a renewal that failed, supabase-js answers every ask for the session with that failure
  and asks the server nothing. A phone whose token ran out while offline went on failing every sync for up to a minute with the network back, and longer with the sync's own
  backoff. A new connection now drops what is remembered of the failure and ends a renewal still out on the old connection. One waiting between two of supabase-js's tries goes on by itself, within 13 s. With no new connection the 60 s hold: they
  spare a server that is down.
  - supabase-js has no call for it, so two of its protected fields are used by name, which the type check and a test through the real library hold to it.
  - Rejected: signing the client in again from the stored session (the same token meets the same 60 s); an expiry of our own beside the library's.

## Consequences
- A sign-in that Supabase ended while the phone was offline is noticed at the next renewal, within the hour, not at the next API call.
- `scripts/device/away.mjs` leaves the real app for "hours" on an emulator (tokens of 150 s, the server's records moved back six hours): kept in memory,
  ended by the phone, renewed by the background run, coming back to a server that has just woken, to a sign-in server that is down, and to a session that
  is over. On the code before, the waking server signed out (Dec 25, emulator): the user's screen exactly. The workout begun offline was still on the phone
  after signing in again.
- The phone check is offline for real: closing `adb reverse` leaves the app's open connections working, so `network(false)` in `scripts/device/phone.mjs` ends those too and
  fails if any is left. Before, 13 of 14 "offline" changes had reached the server at once. `everyday.mjs` now stays offline until the sign-in has to be renewed.
