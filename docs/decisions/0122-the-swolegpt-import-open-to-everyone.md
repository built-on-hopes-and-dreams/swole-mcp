# 0122 — The SwoleGPT import, open to everyone

**Date:** 2027-01-02 · **Status:** accepted · **Builds on:** 0100, 0117

## Context
The import was built for one account at a time on a list. The owner: "open for all please". A review for that found no way to another person's records, and three things that one account never met: the database (a free project, 500 MB) could fill up, one person could hold up everybody's import, and a large one could hold up the server.

## Decision
- **An import starts only where it and its undo fit.** A save writes 7 times what the export weighs and its undo 5 more (16 and 28 MB for a year of everything). The sign-in, the export as it arrives and the save each ask how big the database is, and refuse, with the reason and nothing written, when 13 times the export would take it past 450 MB. A full database takes no writes from anyone, so this protects every other person's training too. An undo may use 40 MB more, 6 kB for each record that came over. A bigger plan is a change of one number (`DATABASE_MOST`). Freed space counts as used until the database gives it back (`VACUUM FULL`), so near the limit imports stay shut rather than open again by themselves.
- **What it no longer needs goes.** The export is emptied with the save. An undone import's two change sets, with the image of every row, stay 90 days, as the app's own do, instead of two years (`app.swolegpt_undone`); not shorter, since what goes takes the log's horizon with it, and an older change of theirs could no longer be undone. A sign-in or a look left open goes after a week (`app.forget_left_swolegpt`, with the worker's other tidying).
- **One person waits in line once.** A sign-in is taken as it is found, so it reads one export however often it comes back; someone whose export is being read can't start another; looks asked for before the first has begun are that one; one save or undo each. Exports are read one at a time, in a line of their own, so a slow SwoleGPT holds up only others who are signing in.
- **The conversion gives way** to other requests every 10 ms (`gently`), rather than running in one piece or in a process of its own. Tests use the same steps in one go (`convert`).
- **They see who will see it.** The first page shows who their own Workouts setting shows workouts to. Old workouts come with their own dates; nobody is notified of them.
- **SwoleGPT's page names the account** that would be given and offers another: a shared phone may be signed in to someone else.

## Consequences
- Measured under a 256 MB heap: six people of a year each at once, and two of 11.75 MB, all saved and undone. The longest wait for anyone else was 0.6 s on a full core; Render's free plan has a tenth of one, so a large account can still slow others for a few seconds.
- The `swolegpt import` workflow says how big the database is when it has run.
