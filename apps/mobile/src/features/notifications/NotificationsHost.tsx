import { useEffect } from 'react';
import { router, usePathname, useRootNavigationState } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { parseNotificationPath, type NotificationRoute } from '@swole/shared';
import { WorkoutSession } from '../../../modules/workout-session';
import { onSignOut } from '../../auth/session';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { pickDay, today } from '../diet/days';
import { startLifestyleReminderSync } from './lifestyleReminders';
import { askForNotifications } from './permission';
import { signOutReminders, startReminderSync } from './reminders';
import { pendingRoute } from './route';
import { registerForFriendPushes } from '../social/push';
import { workoutTimer } from '../workout/timer';
import { startSetTiming } from '../workout/setTiming';
import { startWorkoutSession } from './session';

// A reminder that comes while the app is open still shows (quietly): it may be for another routine.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

// Whatever the next user is, nothing of this one's stays on the lock screen or goes off later.
onSignOut(() => {
  WorkoutSession?.stop();
  workoutTimer.reset();
  void signOutReminders().catch(() => {});
});

/** Phone-only marker: the notification permission was asked for (drafts table, kind/id). */
const ASKED = ['notifications', 'asked'] as const;

/**
 * The app's notifications (ADR 0025), mounted once in the signed-in app: the workout notification,
 * routine and lifestyle reminders, and where a tapped notification goes. Renders nothing.
 */
export function NotificationsHost() {
  const { engine, activeWorkout, routines, templates } = useUserScope();
  const accent = useTheme().colors.accent;
  const ready = !!useRootNavigationState()?.key;
  const pathname = usePathname();

  useEffect(() => WorkoutSession?.setAccent(accent), [accent]);
  useEffect(() => startWorkoutSession(activeWorkout), [activeWorkout]);
  useEffect(() => startSetTiming(activeWorkout), [activeWorkout]);
  useEffect(() => {
    const r = startReminderSync({ engine, routines, templates, active: activeWorkout });
    return () => r.stop();
  }, [engine, routines, templates, activeWorkout]);
  // Lifestyle reminders (X-11), off until the user turns one on.
  useEffect(() => startLifestyleReminderSync(engine).stop, [engine]);

  // Friend pushes (ADR 0029): this phone's token, each time the app opens with notifications on.
  useEffect(() => void registerForFriendPushes(), []);

  // The first workout is when the notification starts to matter: ask then, once.
  useEffect(() => {
    let had = activeWorkout.getState().workout?.id ?? null;
    return activeWorkout.subscribe((s) => {
      const id = s.workout?.id ?? null;
      if (id && id !== had && !engine.drafts.get(...ASKED)) {
        engine.drafts.put(...ASKED, new Date().toISOString());
        void askForNotifications();
      }
      had = id;
    });
  }, [activeWorkout, engine]);

  // Taps: our own notifications arrive as links (+native-intent); reminders through expo-notifications.
  useEffect(() => {
    const fromResponse = (res: Notifications.NotificationResponse | null) => {
      const path = res?.notification.request.content.data?.path;
      const route = typeof path === 'string' ? parseNotificationPath(path) : null;
      if (route) pendingRoute.set(route);
      if (res) Notifications.clearLastNotificationResponse();
    };
    fromResponse(Notifications.getLastNotificationResponse());
    const sub = Notifications.addNotificationResponseReceivedListener(fromResponse);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!ready) return;
    const go = () => {
      const route = pendingRoute.take();
      if (route) open(route, pathname, activeWorkout.getState().workout != null);
    };
    go();
    return pendingRoute.subscribe(go);
  }, [ready, pathname, activeWorkout]);

  return null;
}

/** Goes to a notification's screen; already there, stays. A finished workout's tap goes Home. */
function open(route: NotificationRoute, pathname: string, workoutRunning: boolean) {
  const at = (path: string, go: () => void) => pathname !== path && go();
  switch (route.kind) {
    case 'routine':
      return at(`/routine/${route.id}`, () => router.push({ pathname: '/routine/[id]', params: { id: route.id } }));
    case 'active-workout':
      if (workoutRunning) return at('/workout/active', () => router.push('/workout/active'));
      return at('/', () => router.dismissTo('/'));
    case 'profile':
      return at(`/social/u/${route.username}`, () => router.push({ pathname: '/social/u/[username]', params: { username: route.username } }));
    case 'requests':
      return at('/social/requests', () => router.push('/social/requests'));
    case 'item':
      return at(`/social/post/${route.key}`, () => router.push({ pathname: '/social/post/[key]', params: { key: route.key } }));
    case 'notifications':
      return at('/social/notifications', () => router.push('/social/notifications'));
    case 'home':
      return at('/', () => router.dismissTo('/'));
    case 'lifestyle':
      // Each reminder opens what does what it asks: the weigh-in and check-in sheets, today's food.
      if (route.reminder === 'weigh_in') return at('/body/weigh', () => router.push('/body/weigh'));
      if (route.reminder === 'sleep_checkin') return at('/sleep/checkin', () => router.push('/sleep/checkin'));
      pickDay(today());
      return at('/diet/day', () => router.push('/diet/day'));
  }
}
