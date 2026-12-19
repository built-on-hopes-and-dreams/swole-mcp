# 0025 — Routines and system notifications

**Date:** 2026-12-14 · **Status:** accepted · Builds on ADR 0008 (local-first sync), 0009 (native timer alert), 0023 (templates) · Document shape superseded by 0047

## Decision: routines
- **A routine lays templates onto days.** Two kinds: `weekly` (a template per weekday) and `rotation` (a list walked on the chosen training days). It has a start date, an optional end date, a time zone, a missed-workout rule and an optional reminder time. Shared schema and logic: `packages/shared/src/routines.ts`, all pure.
- **Occurrences are numbered and never stored as status.** Planned workout n keeps its number however the plan moves. A workout started for it carries `scheduled: { routineId, occurrence }`. Which occurrences are done is derived from finished workouts (`doneOccurrences`, the day the workout started in the routine's zone), and `resolveRoutine` lays the rest onto days. Deleting a workout un-does its occurrence; nothing to clean up.
- **Missed-workout rule** (chosen per routine):
  - `skip`: workout n stays on its day; not done by then means skipped.
  - `carry`: a training day that passes with nothing done keeps that workout waiting; the rest move back one, and what no longer fits before the end date drops off.
  - `carry-extend`: as carry, but the routine runs past its end date until every workout is done (needs an end date; it stops looking about three years past today). An ended routine never extends.
- **Edits keep the past.** Saving a change to what decides placement (`routinePlanKey`: dates, zone, rule, kind, days, templates) runs `replanRoutine`: what already happened goes into `history` and the new plan counts from today (`planFrom`). A new name, note or reminder moves nothing. If the running workout belongs to the routine, it is re-pointed to the due occurrence of the same template under the new plan, or unlinked.
- **End vs delete.** End sets `endedAt` (kept, shown as ended). Delete is a tombstone that keeps the last document, because finished workouts still name the routine; it can be restored.
- **Synced like templates**: table `workout_routines` (RLS, no deletes), entity `routine` in the outbox and pull.

## Decision: notifications
- **One general layer, two transports.**
  - The running workout is a native **foreground service** (`modules/workout-session`, type `health`): a sticky notification with elapsed time as a chronometer, and while resting a countdown chronometer plus a determinate progress bar of the rest left (full at the start, empty at zero), re-posted every second. A partial wake lock is held only until the rest ends. Tap opens the active workout. Swiping the app away keeps it; finishing, discarding or signing out stops it.
  - "Rest over" is a heads-up on a high-importance silent `timer` channel, posted by the service only when the app is not in front, at most once per rest, skipped if the rest ended over 60 s ago, removed after 2 minutes or when the app comes to the front.
  - Scheduled reminders use `expo-notifications` local DATE triggers (`routine:<id>:<occurrence>`, 14 days ahead, at most 40), kept in step by a diff on start, on foreground, on routine/template/workout changes and when the running workout changes. Done, in-progress, past and deleted-template workouts get none, and one already on screen is taken down. Under carry only a routine's first reminder names its workout; later ones say "Workout day", because a day missed with the app closed moves them and a scheduled notification can't follow.
- **Channels are shared contracts** (`packages/shared/src/notifications.ts`): `workout` (low), `timer` (high), `reminders` (default), `social` (reserved for friends).
- **Taps are deep links.** Every notification carries `swole://notification/<route>`; `parseNotificationPath` turns it into a route kind (`active-workout`, `routine`, `home`; unknown → home). `+native-intent` hands it to a pending-route store and the host opens it once navigation is ready, so a cold start and a warm tap take the same path. Friends adds route kinds here.
- **Permission** is asked on the first workout start and when a reminder is turned on; denied permission changes nothing else, and the routine editor says reminders are off.

## Why not
- expo-notifications for the workout notification: it can't run a foreground service, a chronometer or a progress bar that moves while JS sleeps. A third-party notification library would add another native dependency for one notification; a small module of our own is easy to read and change.
- Storing each occurrence's status: every edit, delete and late finish would have to rewrite it. Deriving it makes those cases free.
- Server push for reminders: they depend only on the phone's own data and must work offline.
