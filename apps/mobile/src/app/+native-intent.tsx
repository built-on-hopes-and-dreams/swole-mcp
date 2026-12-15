import { parseInvite, parseNotificationPath } from '@swole/shared';
import { OAUTH_CALLBACK_PATH } from '../auth/constants';
import { pendingRoute } from '../features/notifications/route';

/**
 * Links the app is opened with. https://docs.expo.dev/router/advanced/native-intent/
 * - The OAuth redirect (swole://auth/callback?code=…) is consumed by expo-web-browser's auth
 *   session; stop the router from also treating it as a screen.
 * - A notification's link (swole://notification/…, ADR 0025) is held and opened by the signed-in
 *   app, which knows what is in the stack; a cold start lands on Home first.
 * - A friend's invite (swole://u/<username>, a QR code, ADR 0029) opens their profile the same way.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (path.includes(OAUTH_CALLBACK_PATH)) return null;
  const invite = parseInvite(path);
  const route = parseNotificationPath(path) ?? (invite ? ({ kind: 'profile', username: invite } as const) : null);
  if (route) {
    pendingRoute.set(route);
    return initial ? '/' : null;
  }
  return path;
}
