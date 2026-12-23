import { requireNativeModule, type EventSubscription } from 'expo';
import { Platform } from 'react-native';

type HealthIntentModule = {
  /** Health Connect's "why this app reads health data" action the app was opened with, once. */
  takeLaunchAction(): string | null;
  addListener(event: 'onHealthIntent', fn: (e: { action: string }) => void): EventSubscription;
};

/**
 * Health Connect's privacy-policy intents (android/…/HealthIntentModule.kt): the app opens the page that
 * explains its use of health data. Required on Android (ADR 0031); null on iOS, where Apple Health has no such link.
 */
export const HealthIntent = Platform.OS === 'android' ? requireNativeModule<HealthIntentModule>('HealthIntent') : null;
