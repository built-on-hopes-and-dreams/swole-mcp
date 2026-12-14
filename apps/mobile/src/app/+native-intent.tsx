import { parseNotificationPath } from '@swole/shared';
import { OAUTH_CALLBACK_PATH } from '../auth/constants';
import { pendingRoute } from '../features/notifications/route';

/**
 * Links the app is opened with. https://docs.expo.dev/router/advanced/native-intent/
 * - The OAuth redirect (swole://auth/callback?code=…) is consumed by expo-web-browser's auth
 *   session; stop the router from also treating it as a screen.
 * - A notification's link (swole://notification/…, ADR 0025) is held and opened by the signed-in
 *   app, which knows what is in the stack; a cold start lands on Home first.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (path.includes(OAUTH_CALLBACK_PATH)) return null;
  const route = parseNotificationPath(path);
  if (route) {
    pendingRoute.set(route);
    return initial ? '/' : null;
  }
  return path;
}
