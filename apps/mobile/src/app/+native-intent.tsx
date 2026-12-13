import { OAUTH_CALLBACK_PATH } from '../auth/constants';

/**
 * The OAuth redirect (swole://auth/callback?code=…) is consumed by expo-web-browser's auth
 * session; stop the router from also treating it as a screen.
 * https://docs.expo.dev/router/advanced/native-intent/
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.includes(OAUTH_CALLBACK_PATH) ? null : path;
}
