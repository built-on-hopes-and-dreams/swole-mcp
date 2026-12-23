// The phone's clock setting for render tests: 24-hour unless a test changes it.
export const setting = { h24: true };
export const PhoneClock = { is24Hour: () => setting.h24 };
