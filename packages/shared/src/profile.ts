/**
 * Profile + onboarding contracts. The DB enforces the same invariants (supabase/migrations):
 * username format/uniqueness/immutability, value ranges, and "onboarded ⇒ required fields set".
 * See docs/features/profile.md.
 */
import { z } from 'zod';
import { measurementKind, type MeasurementKindId } from './body.ts';
import { unitPrefsSchema } from './units.ts';
import { deviceDay } from './db/time.ts';

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
/** Lowercase, starts with a letter, letters/digits/underscore. Mirrored by a DB check constraint. */
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;
export const DISPLAY_NAME_MAX = 40;

export const SEXES = ['female', 'male', 'unspecified'] as const;
export type Sex = (typeof SEXES)[number];
export const SEX_LABELS: Record<Sex, string> = { female: 'Female', male: 'Male', unspecified: 'Prefer not to say' };

export const AGE_YEARS = { min: 13, max: 120 } as const;

/** Usernames are compared lowercase; trims and lowercases what the user typed. */
export const normalizeUsername = (raw: string) => raw.trim().toLowerCase();

export const usernameSchema = z
  .string()
  .transform(normalizeUsername)
  .pipe(
    z
      .string()
      .min(USERNAME_MIN, `At least ${USERNAME_MIN} characters`)
      .max(USERNAME_MAX, `At most ${USERNAME_MAX} characters`)
      .regex(/^[a-z]/, 'Start with a letter')
      .regex(USERNAME_PATTERN, 'Letters, numbers and _ only'),
  );

export const displayNameSchema = z
  .string()
  .transform((s) => s.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'Add a display name').max(DISPLAY_NAME_MAX, `At most ${DISPLAY_NAME_MAX} characters`));

/**
 * Whole years of age on a civil date (one rule for every age by day: the profile's age, references,
 * under-18). Both are local dates; today's is `deviceDay(new Date())` on the phone.
 */
export function ageOnDay(birthDate: string, day: string): number {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = day.split('-').map(Number) as [number, number, number];
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

export const birthDateSchema = z.iso.date('Enter a valid date').refine(
  (s) => {
    const a = ageOnDay(s, deviceDay(new Date()));
    return a >= AGE_YEARS.min && a <= AGE_YEARS.max;
  },
  { message: `You must be ${AGE_YEARS.min} or older` },
);

const measured = (id: MeasurementKindId) => {
  const k = measurementKind(id);
  return z.number().min(k.min, `${k.label} looks too low`).max(k.max, `${k.label} looks too high`);
};
export const statureSchema = measured('height');
export const bodyMassSchema = measured('weight');

export const profileSchema = z.object({
  username: z.string().nullable(),
  displayName: z.string().nullable(),
  /** Public URL of the uploaded picture, else the sign-in provider's picture, else null. */
  avatarUrl: z.string().nullable(),
  birthDate: z.string().nullable(),
  sex: z.enum(SEXES).nullable(),
  /** Metres: the latest height among the body measurements. */
  statureM: z.number().nullable(),
  /** Kilograms: the latest weight among the body measurements. */
  bodyMassKg: z.number().nullable(),
  units: unitPrefsSchema.nullable(),
  onboardedAt: z.string().nullable(),
});
export type Profile = z.infer<typeof profileSchema>;

/** GET /me — the signed-in user + profile. Cached per user on device. */
export const meResponseSchema = z.object({
  id: z.uuid(),
  email: z.string().nullable(),
  /** Supabase identity providers linked to this user, e.g. ['email', 'google']. */
  providers: z.array(z.string()),
  createdAt: z.string(),
  profile: profileSchema,
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/** GET /usernames/:username — live availability while typing (the DB unique index is the real guard). */
export const usernameAvailabilitySchema = z.object({
  username: z.string(),
  available: z.boolean(),
  reason: z.enum(['taken', 'invalid']).optional(),
});
export type UsernameAvailability = z.infer<typeof usernameAvailabilitySchema>;

// ── onboarding ─────────────────────────────────────────────────────────────────

export const ONBOARDING_STEPS = ['basics', 'units', 'body'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Which step a user resumes at — derived from saved data, never stored separately. */
export function onboardingStep(p: Profile): OnboardingStep | 'done' {
  if (p.onboardedAt) return 'done';
  if (!p.username || !p.displayName) return 'basics';
  if (!p.units) return 'units';
  return 'body';
}

/** Fields required before `completeOnboarding` (mirrors the DB check `profiles_onboarded_complete`). */
export const isProfileComplete = (p: Profile) =>
  !!(p.username && p.displayName && p.units && p.birthDate && p.sex && p.statureM && p.bodyMassKg);
