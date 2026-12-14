# Notifications

**Status:** in progress
**Owner area:** mobile (native + JS) + shared

## What
A sticky notification for the running workout (time, sets done, rest countdown with a moving bar), a heads-up when a rest ends while the app is in the background, and routine reminders on workout days. Tapping opens the active workout, or the routine.

## Where
- shared: `packages/shared/src/notifications.ts` (channels, route kinds, `notificationPath`, `parseNotificationPath`).
- native: `apps/mobile/modules/workout-session` (Kotlin foreground service, channels, notification builders).
- mobile: `src/features/notifications/` (`NotificationsHost.tsx`, `session.ts` + `sessionView.ts`, `reminders.ts` + `reminderSync.ts`, `permission.ts`, `route.ts`); `src/app/+native-intent.tsx`; host mounted in `(main)/_layout.tsx`.
- config: `expo-notifications` plugin in `app.json` (icon `assets/notification-icon.png`, accent, default channel `reminders`).

## Decisions
- ADR 0025. Workout + rest = native foreground service; reminders = expo-notifications DATE triggers.
- Taps are `swole://notification/<route>` links; new features add route kinds and channels in shared.
- JS sends the session only when its view changes (`sameView`); the service ticks the bar itself.

## Gotchas
- Needs a native rebuild (`npm run android:local -- --clean`) after any change in the module or plugin.
- Android 14+: the service starts with type `health`; if a background start is refused it falls back to a plain notification.
- `redirectSystemPath`: returning `null` on a warm link means "don't navigate"; on the first link `null` or `/` opens Home. The pending route opens once navigation is ready.
- Sign-out (button or dead session) stops the service, stops the reminder sync, waits for a run in flight, then clears scheduled and shown `routine:` reminders (`signOutReminders`).
- React unmounting (activity destroyed, app swiped away) must not stop the service: only the workout ending or sign-out does.
- Reminders are inexact (no exact-alarm permission): Doze can delay them a few minutes. Under carry only the first names its workout, since a missed day moves the rest.
