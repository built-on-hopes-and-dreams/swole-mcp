import { requireOptionalNativeModule, type EventSubscription } from 'expo';

type HealthIntentModule = {
  /** Health Connect's "why this app reads health data" action the app was opened with, once. */
  takeLaunchAction(): string | null;
  addListener(event: 'onHealthIntent', fn: (e: { action: string }) => void): EventSubscription;
};

/**
 * Health Connect's privacy-policy intents (android/…/HealthIntentModule.kt): the app opens the page that
 * explains its use of health data. null where the module isn't built (iOS: Apple Health has no such link).
 */
export const HealthIntent = requireOptionalNativeModule<HealthIntentModule>('HealthIntent');
