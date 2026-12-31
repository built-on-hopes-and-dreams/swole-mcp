import { INVITE_PATH_PREFIX, SWOLEGPT_OPEN, parseInvite, parseNotificationPath } from '@swole/shared';
import { OAUTH_CALLBACK_PATH } from '../auth/constants';
import { env } from '../lib/env';
import { importLink } from '../features/swolegpt/link';
import { pendingRoute } from '../features/notifications/route';

/**
 * Links the app is opened with. https://docs.expo.dev/router/advanced/native-intent/
 * - The OAuth redirect (swole://auth/callback?code=…) is consumed by expo-web-browser's auth
 *   session; stop the router from also treating it as a screen.
 * - A notification's link (swole://notification/…, ADR 0025) is held and opened by the signed-in
 *   app, which knows what is in the stack; a cold start lands on Home first.
 * - A friend's invite (swole://u/<username>, from its web page or a QR code, ADR 0111) opens their profile the same way.
 * - A link of the SwoleGPT import goes where `importLink` says.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (path.includes(OAUTH_CALLBACK_PATH)) return null;
  const ours = importLink(path, initial, SWOLEGPT_OPEN);
  if (ours !== undefined) return ours;
  const invite = parseInvite(path, env.apiBaseUrl);
  const route = parseNotificationPath(path) ?? (invite ? ({ kind: 'profile', username: invite } as const) : null);
  if (route) {
    pendingRoute.set(route);
    return initial ? '/' : null;
  }
  // Android hands over every link of ours under /u/, a mistyped or cut one too: the friend can still be looked up by name.
  if (path.toLowerCase().startsWith(`${env.apiBaseUrl}/${INVITE_PATH_PREFIX}`.toLowerCase())) return '/social/search';
  return path;
}
