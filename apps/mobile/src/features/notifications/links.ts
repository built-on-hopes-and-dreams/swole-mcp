import Constants from 'expo-constants';

/** The app's link scheme (app.json "scheme"), for links a native notification opens. */
export const NOTIFICATION_SCHEME: string = (() => {
  const s = Constants.expoConfig?.scheme;
  return (Array.isArray(s) ? s[0] : s) ?? 'swole';
})();
