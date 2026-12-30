# Notifications

**Status:** in progress
**Owner area:** mobile (native + JS) + shared

## What
A sticky notification for the running workout (time, sets done, rest countdown with a moving bar), a heads-up when a rest ends while the app is in the background, routine reminders on workout days, and lifestyle reminders (weigh-in, meal logging per meal slot at the slot's own time, morning check-in, daily stack; each off until turned on with its time in Profile → Lifestyle). Tapping opens the active workout, the routine, or the screen the reminder asks for.

## Where
- shared: `packages/shared/src/notifications.ts` (channels, route kinds, `notificationPath`, `parseNotificationPath`).
- native: `apps/mobile/modules/workout-session` (Kotlin foreground service, channels, notification builders).
- mobile: `src/features/notifications/` (`NotificationsHost.tsx`, `signOut.ts` (loaded by `index.ts`: a sign-in can end in the background run, with no screen), `session.ts` + `sessionView.ts`, `reminders.ts` + `inStep.ts` (scheduling what both kinds plan) + `reminderSync.ts`, `lifestyleReminders.ts` + `lifestylePlan.ts` + `ReminderRow.tsx`, `permission.ts`, `route.ts`); `src/app/+native-intent.tsx`; host mounted in `(main)/_layout.tsx`; the background task re-plans lifestyle reminders.
- shared: `lifestyle-reminders.ts` (`planLifestyleReminders`), `REMINDERS` in `lifestyle-constants.ts`.
- config: `expo-notifications` plugin in `app.json` (icon `assets/notification-icon.png`, accent, default channel `reminders`).

## Decisions
- ADR 0025. Workout + rest = native foreground service; reminders = expo-notifications DATE triggers.
- Taps are `swole://notification/<route>` links; new features add route kinds and channels in shared.
- JS sends the session only when its view changes (`sameView`); the service ticks the bar itself.

## Gotchas
- Needs a native rebuild (`npm run android:local -- --clean`) after any change in the module or plugin.
- Android 14+: the service starts with type `health`; if a background start is refused it falls back to a plain notification.
- `redirectSystemPath`: returning `null` on a warm link means "don't navigate"; on the first link `null` or `/` opens Home. The pending route opens once navigation is ready.
- Sign-out (button or dead session) stops the service, stops the reminder syncs (the background run's too), waits only for reminder planning in flight (never a health import, which stops between kinds and calls), then clears scheduled and shown `routine:` and `lifestyle:` reminders (`signOutReminders`). Every planning run first waits for the last sign-out's clear (`afterSignOutClear`, `createClearGate`), so a late clear never removes the next user's reminders.
- React unmounting (activity destroyed, app swiped away) must not stop the service: only the workout ending or sign-out does.
- Reminders are inexact (no exact-alarm permission): Doze can delay them a few minutes. Under carry only the first names its workout, since a missed day moves the rest.
- Lifestyle reminders (`lifestyle:<kind>:<day>` ids, channel `lifestyle`) cover a week ahead, 24 at most (iOS keeps 64 pending and routines take up to 40); a day's reminder is left out, or taken down if shown, once what it asks for is done. Without the health-data consent only the weigh-in reminder is kept.
