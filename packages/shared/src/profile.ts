/**
 * Profile + onboarding contracts. The DB enforces the same invariants (supabase/migrations):
 * username format/uniqueness/immutability, value ranges, and "onboarded ⇒ required fields set".
 * See docs/features/profile.md.
 */
import { z } from 'zod';
import { unitPrefsSchema } from './units.ts';

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
/** Lowercase, starts with a letter, letters/digits/underscore. Mirrored by a DB check constraint. */
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,19}$/;
export const DISPLAY_NAME_MAX = 40;

export const SEXES = ['female', 'male', 'unspecified'] as const;
export type Sex = (typeof SEXES)[number];
export const SEX_LABELS: Record<Sex, string> = { female: 'Female', male: 'Male', unspecified: 'Prefer not to say' };

/** SI ranges. Mirrored by DB check constraints. */
export const STATURE_M = { min: 0.5, max: 2.75 } as const;
export const BODY_MASS_KG = { min: 20, max: 400 } as const;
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

/** Whole years between an ISO date (YYYY-MM-DD) and `today`. */
export function ageOn(birthDate: string, today = new Date()): number {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  let age = today.getUTCFullYear() - y;
  const beforeBirthday = today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

export const birthDateSchema = z.iso.date('Enter a valid date').refine(
  (s) => {
    const a = ageOn(s);
    return a >= AGE_YEARS.min && a <= AGE_YEARS.max;
  },
  { message: `You must be ${AGE_YEARS.min} or older` },
);

export const statureSchema = z.number().min(STATURE_M.min, 'Height looks too low').max(STATURE_M.max, 'Height looks too high');
export const bodyMassSchema = z.number().min(BODY_MASS_KG.min, 'Weight looks too low').max(BODY_MASS_KG.max, 'Weight looks too high');

export const profileSchema = z.object({
  username: z.string().nullable(),
  displayName: z.string().nullable(),
  /** Public URL of the uploaded picture, else the sign-in provider's picture, else null. */
  avatarUrl: z.string().nullable(),
  birthDate: z.string().nullable(),
  sex: z.enum(SEXES).nullable(),
  /** metres */
  statureM: z.number().nullable(),
  /** kilograms */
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

/**
 * PATCH /me/profile. Every field optional; send only what changed.
 * `username` is accepted only while it is unset (409 `username_locked` otherwise).
 * `avatarPath` is a path in the `avatars` bucket under the caller's own folder (`<uid>/…`), or
 * null to remove the picture.
 * `completeOnboarding` stamps `onboardedAt`; fails (400) unless every required field is set.
 */
export const profileUpdateSchema = z
  .object({
    username: usernameSchema,
    displayName: displayNameSchema,
    avatarPath: z.string().max(200).nullable(),
    birthDate: birthDateSchema,
    sex: z.enum(SEXES),
    statureM: statureSchema,
    bodyMassKg: bodyMassSchema,
    units: unitPrefsSchema,
    completeOnboarding: z.literal(true),
  })
  .partial()
  .strict();
export type ProfileUpdate = z.input<typeof profileUpdateSchema>;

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
