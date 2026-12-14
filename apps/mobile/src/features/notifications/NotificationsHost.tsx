import { useEffect } from 'react';
import { router, usePathname, useRootNavigationState } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { parseNotificationPath, type NotificationRoute } from '@swole/shared';
import { WorkoutSession } from '../../../modules/workout-session';
import { onSignOut } from '../../auth/session';
import { getMeta, setMeta } from '../../data/pull';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { askForNotifications } from './permission';
import { signOutReminders, startReminderSync } from './reminders';
import { pendingRoute } from './route';
import { startWorkoutSession } from './session';

// A reminder that comes while the app is open still shows (quietly): it may be for another routine.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

// Whatever the next user is, nothing of this one's stays on the lock screen or goes off later.
onSignOut(() => {
  WorkoutSession?.stop();
  void signOutReminders().catch(() => {});
});

const ASKED_KEY = 'notifications_asked';

/**
 * The app's notifications (ADR 0025), mounted once in the signed-in app: the workout notification,
 * routine reminders, and where a tapped notification goes. Renders nothing.
 */
export function NotificationsHost() {
  const { db, activeWorkout, routines, templates } = useUserScope();
  const accent = useTheme().colors.accent;
  const ready = !!useRootNavigationState()?.key;
  const pathname = usePathname();

  useEffect(() => WorkoutSession?.setAccent(accent), [accent]);
  useEffect(() => startWorkoutSession(activeWorkout), [activeWorkout]);
  useEffect(() => {
    const r = startReminderSync({ db, routines, templates, active: activeWorkout });
    return () => r.stop();
  }, [db, routines, templates, activeWorkout]);

  // The first workout is when the notification starts to matter: ask then, once.
  useEffect(() => {
    let had = activeWorkout.getState().workout?.id ?? null;
    return activeWorkout.subscribe((s) => {
      const id = s.workout?.id ?? null;
      if (id && id !== had && !getMeta(db, ASKED_KEY)) {
        setMeta(db, ASKED_KEY, new Date().toISOString());
        void askForNotifications();
      }
      had = id;
    });
  }, [activeWorkout, db]);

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
  if (route.kind === 'routine') {
    if (pathname !== `/routine/${route.id}`) router.push({ pathname: '/routine/[id]', params: { id: route.id } });
  } else if (route.kind === 'active-workout' && workoutRunning) {
    if (pathname !== '/workout/active') router.push('/workout/active');
  } else if (pathname !== '/') router.dismissTo('/');
}
