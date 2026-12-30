/**
 * Consent notices under India's Digital Personal Data Protection Act 2023 and its Rules (lifestyle X-7, 2.12): health
 * data at first lifestyle use, and a phone's health store (Health Connect on Android, Apple Health on iPhone) when it is
 * linked. Rule 3 of the DPDP Rules 2025 asks a notice to stand on its own, in plain language, with each item of data and
 * its purpose, and a link to where one withdraws, uses one's rights and complains to the Board. So `items` and `note`
 * are on the screen that asks, short, and `rights` is one tap from it (ADR 0092).
 *
 * The text is versioned: `app.consents.notice_version` holds the version agreed to. A change to which data or what for is a new
 * version that is asked again. A change of words alone is a new version too, and names in `covers` the earlier ones
 * whose consent holds for it.
 */

/** Purposes the app asks consent for (a subset of `app.consents.purpose`; terms and privacy are the sign-up's). */
export const CONSENT_PURPOSES = ['health_data', 'health_connect'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export interface ConsentNotice {
  version: string;
  /** Earlier versions about the same data and purposes in other words: who agreed to one has agreed to this. */
  covers: readonly string[];
  title: string;
  /** Each item of personal data and what it is used for. */
  items: readonly { data: string; purpose: string }[];
  /** Who else sees it, and where to stop. */
  note: string;
  /** What withdrawing does. */
  withdraw: string;
}

/** How to use one's rights under the Act, for every notice. */
export const CONSENT_RIGHTS = [
  'See and correct your data where you logged it. Export or erase all of it in Profile, Your data.',
  'You can also complain to the Data Protection Board of India.',
] as const;

export const CONSENT_NOTICES: Record<ConsentPurpose, ConsentNotice> = {
  health_data: {
    version: '2026-12-30',
    covers: ['2026-12-21'],
    title: 'What Lifestyle keeps',
    items: [
      { data: 'Food, water, supplements, recipes and targets', purpose: 'Your day against your targets, nutrients and energy' },
      { data: 'Weight, body fat, measurements and cycle days', purpose: 'Your trends, and body weight in workouts' },
      { data: 'Sleep, morning check-ins, heart rate, HRV, breathing, blood oxygen and skin temperature', purpose: 'Your sleep, your recovery and how they go with training' },
      { data: 'Progress photos', purpose: 'Seeing change over time. Only you can open them' },
    ],
    note: 'Agents see this only if you allow it, and never photos or cycle days. Stop any time in Profile, Lifestyle.',
    withdraw: 'Swole and your agents stop recording food, body fat, measurements, cycle days, photos and sleep, and nothing more is read from your phone’s health store. Weigh-ins you log go on, for your workouts. What you logged stays until you erase it.',
  },
  health_connect: {
    version: '2026-12-30',
    covers: ['2026-12-21'],
    title: 'What Swole reads',
    items: [
      { data: 'Weight, body composition and BMR', purpose: 'Weigh-ins without typing' },
      { data: 'Sleep, heart rate, HRV, breathing, blood oxygen and skin temperature', purpose: 'Your nights and recovery' },
      { data: 'Steps', purpose: 'Your day and your energy' },
      { data: 'Period days, if cycle markers are on', purpose: 'Cycle days on your weight chart' },
      { data: 'Food, water, weigh-ins and sleep you log, if you turn on writing', purpose: 'Other apps on your phone' },
    ],
    note: 'Also read in the background, and kept in your account for your other phones and the agents you allow. Stop any time in Profile, Health Connect (Apple Health on an iPhone).',
    withdraw: 'Unlink in Profile, Health Connect (Apple Health on an iPhone), and take away Swole’s access in your phone’s health settings. What was read stays until you erase it.',
  },
};

/** Whether a consent to `version` holds for the notice shown now. */
export const consentHolds = (purpose: ConsentPurpose, version: string): boolean => {
  const n = CONSENT_NOTICES[purpose];
  return n.version === version || n.covers.includes(version);
};
