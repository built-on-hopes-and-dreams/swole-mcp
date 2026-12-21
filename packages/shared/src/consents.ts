/**
 * Consent notices under India's Digital Personal Data Protection Act 2023 and its Rules (lifestyle X-7,
 * 2.12): health data at first lifestyle use, and a phone's health store (Health Connect on Android,
 * Apple Health on iPhone) when it is linked. Each notice lists the personal data, the purpose, what it
 * makes possible, how to withdraw, how to use one's rights and how to complain (DPDP Rules 2025, rule
 * 3). The text is versioned: a change to it is a new version, and the app asks again.
 * `app.consents.purpose` holds the purpose and `notice_version` the version agreed to.
 */

/** Purposes the app asks consent for (a subset of `app.consents.purpose`; terms and privacy are the sign-up's). */
export const CONSENT_PURPOSES = ['health_data', 'health_connect'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export interface ConsentNotice {
  version: string;
  title: string;
  /** Each item of personal data and what it is used for. */
  items: readonly { data: string; purpose: string }[];
  /** What agreeing makes possible. */
  enables: string;
  /** How to withdraw, and what withdrawing does. */
  withdraw: string;
  /** The user's rights under the Act and how to use them. */
  rights: string;
}

const RIGHTS =
  'You can see and correct your data where you logged it, and export or erase all of it at any time in Profile > Your data. To nominate someone to act for you, or for any question or grievance, write to our grievance contact below; we answer within the time the DPDP Rules set. If you are not satisfied, you may complain to the Data Protection Board of India.';

export const CONSENT_NOTICES: Record<ConsentPurpose, ConsentNotice> = {
  health_data: {
    version: '2026-12-21',
    title: 'Your food, body and sleep data',
    items: [
      { data: 'Food and drink you log, water, supplements, recipes and your nutrition targets', purpose: 'Showing your day against your targets, your nutrients and your energy expenditure' },
      { data: 'Body fat, tape measurements and cycle markers if you turn them on, and body weight (weigh-ins are also your workouts’ body weight, so they are kept with your training too)', purpose: 'Your weight trend, rate of change and body composition, and body weight on your workouts' },
      { data: 'Sleep, overnight heart rate, HRV, breathing rate, blood oxygen and skin temperature, and morning check-ins', purpose: 'Your sleep figures, your normal ranges and how sleep and training relate' },
      { data: 'Progress photos (sealed on your phone before upload; we cannot open them)', purpose: 'Comparing how you look over time' },
    ],
    enables: 'The Lifestyle tab, the Body, Diet, Sleep and Together sections of Progress, and the fuel and rest line on your workouts. Agents you connect see this data only if you give them the health permission; they never see photos or cycle markers.',
    withdraw: 'Withdraw in Profile > Lifestyle. Swole and your agents then record no more food, body fat, measurements, cycle markers, photos or sleep, and nothing is imported from your phone’s health store; weigh-ins go on, as your workouts use them. What you logged stays yours to export or erase in Profile > Your data.',
    rights: RIGHTS,
  },
  health_connect: {
    version: '2026-12-21',
    title: 'Reading and writing your phone’s health data',
    items: [
      { data: 'Weight, body fat, lean, bone and water mass and BMR from scales and apps', purpose: 'Weigh-ins and body composition without typing them' },
      { data: 'Sleep sessions and stages, heart rate during sleep, HRV, breathing rate, blood oxygen and skin temperature', purpose: 'Your nights and recovery signals from your watch, band or ring' },
      { data: 'Daily steps', purpose: 'Steps on your day and beside your energy expenditure' },
      { data: 'Period days, only if you turn cycle markers on', purpose: 'Shading cycle days on your weight chart' },
      { data: 'Only if you turn it on: your food, water, weigh-ins and sleep written back', purpose: 'Other apps on your phone seeing what you logged in Swole' },
    ],
    enables: 'Swole reads these when you open it and in the background, and keeps them in your account so they reach your other phones and the agents you allow.',
    withdraw: 'Unlink in Profile > Health Connect (or Apple Health), and remove Swole’s access in the system’s health settings. Swole then reads and writes nothing more; what it imported stays until you delete it or your account.',
    rights: RIGHTS,
  },
};
