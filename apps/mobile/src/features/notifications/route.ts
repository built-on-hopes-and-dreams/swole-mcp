import type { NotificationRoute } from '@swole/shared';

/**
 * A tapped notification's destination, held until the signed-in app can go there (ADR 0025).
 * Taps arrive before navigation is ready (a cold start) or while signed out; the host component
 * (NotificationsHost) takes it once it is mounted. A newer tap replaces an older one.
 */
let pending: NotificationRoute | null = null;
const listeners = new Set<() => void>();

export const pendingRoute = {
  set(r: NotificationRoute) {
    pending = r;
    listeners.forEach((l) => l());
  },
  take(): NotificationRoute | null {
    const r = pending;
    pending = null;
    return r;
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
};
