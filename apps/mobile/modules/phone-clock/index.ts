import { requireNativeModule } from 'expo';

type PhoneClockModule = {
  /** The phone's own "Use 24-hour format" setting, as it is now. */
  is24Hour(): boolean;
};

/**
 * The phone's clock setting: android/…/PhoneClockModule.kt, ios/PhoneClockModule.swift. JavaScript's
 * Intl only knows the language's usual clock, not the switch the user set. Read it through lib/clock.
 */
export const PhoneClock = requireNativeModule<PhoneClockModule>('PhoneClock');
