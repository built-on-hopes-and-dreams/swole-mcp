# 0100 — The SwoleGPT import signs in, is looked at, and is saved or undone whole

**Date:** 2026-12-31 · **Status:** accepted, switched off · **Builds on:** 0097

## Context
The conversion is proved (0097). What was left: how a person proves an old account is theirs, how the choices reach the save, and how up to three years of records are written at once on a small server. The user: "we need a deterministic approach ... no surprises for specific users, and also no fallbacks or try catch silent logging".

## Decision
- **They sign in to SwoleGPT.** Swole's API is a client of SwoleGPT's own sign-in (OAuth 2.1, PKCE), with one permission: read one export. The code comes back to a page of the API and from there to the app; only the person who began can use it, once. The tokens are used for that one read and not kept.
- **One old account belongs to one Swole account,** and one Swole account to one old account, from the first save until the last import is undone. Looking ties nothing.
- **What is looked at is what is saved.** The review is made by the function that saves, and has a name: a hash of every row it would write. The save sends that name back. If anything would come out otherwise, nothing is written and they look again.
- **Nothing is chosen for them.** Workouts and food days in both apps, and whether warm-ups count, have no answer until they give one, and the server refuses a save without it. A progression rule is off until switched on.
- **One transaction, one change set.** All of it or none. A lock that ends with the transaction says that it is under way, so a server that stops leaves nothing half done and nothing marked as running. Before it begins the import notes that it stopped, and takes the note back with the save: whatever cuts it short, the page says so.
- **One person at a time.** Working an account out takes about 12 times its size in memory, so looks, saves and undos wait their turn, and an export may be 12 MB (three years of everything are 6.5). Exports are read one at a time too, in a line of their own. Measured on Jan 2, 2027 under a 256 MB heap: two of 11.75 MB, and six people of a year each at once, all saved and undone, with no wait over 2 s for anyone else.
- **Undo is the one undo** (`undo_change`). It refuses, with the reason, once something in the import was changed or built on.
- **It is closed by one switch.** `SWOLEGPT_OPEN` is off: the app shows no way in, and every door of the API answers 403 `swolegpt_closed`. `SWOLEGPT_URL` in render.yaml has to come with it; a test holds the two together.

## Foundations it changed
- Rows are written and removed in batches of whole statements (`buildInserts`, `buildDeletes`), for every command, not one statement a row.
- Medals of one workout and of a whole history come from one function (`withMedalsOf`).
- Undo asks for changed rows in bulk (`changedSince`), and what counts as a food of the open tables is written once (`diet/open-tables.ts`).

## Consequences
- A made-up account of three years (30,560 rows) is saved in 12 s and undone in 8 s under a 400 MB heap.
- Opening it needs SwoleGPT to release its sign-in page and its export first.
