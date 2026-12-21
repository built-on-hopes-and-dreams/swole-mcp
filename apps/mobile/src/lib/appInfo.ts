/**
 * The app's own name for itself: its version (app.json `expo.version`) and the platform it runs on.
 * A build without a version is a build fault, so it throws rather than make one up.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export function appVersion(): string {
  const v = Constants.expoConfig?.version;
  if (!v) throw new Error('app.json has no expo.version: the build carries no app version');
  return v;
}

/** The platforms the app is built for, as the device record and User-Agents name them. */
export type AppPlatform = 'android' | 'ios';

export function appPlatform(): AppPlatform {
  if (Platform.OS === 'android' || Platform.OS === 'ios') return Platform.OS;
  throw new Error(`Swole is built for Android and iOS, not ${Platform.OS}`);
}
