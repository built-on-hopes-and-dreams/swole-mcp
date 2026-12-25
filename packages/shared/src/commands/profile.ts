/**
 * Your profile, onboarding and privacy (ADR 0048). Weight and height are body measurements (ADR 0073),
 * never profile fields: onboarding asks for the first of each, and get_profile reads the latest. Agents read the profile; only the app changes it. A username is
 * unique across accounts, so choosing one runs on the server only.
 */
import { z } from 'zod';
import { birthDateSchema, displayNameSchema, usernameSchema, SEXES } from '../profile.ts';
import { PRIVACY_KINDS, PRIVACY_KIND_AUDIENCES, SOCIAL_LIMITS, SOCIAL_NOTIFICATION_KINDS, privacySettingsSchema, type Audience } from '../social.ts';
import { CHOOSABLE_SET_TYPES, countedSetTypes, type SetTypeId } from '../set-types.ts';
import { unitPrefsSchema } from '../units.ts';
import { happenedAt, latestMeasurement, profileView } from './data.ts';
import { CommandError, defineCommand, noticeSchema } from './define.ts';
import { addMeasurements, measurementReading } from './measurements.ts';

const doneOut = z.object({ notices: z.array(noticeSchema) });
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };

export const getProfile = defineCommand({
  name: 'get_profile',
  title: 'Get your profile',
  description:
    'Your latest body weight (kg) and height (m) among your body measurements (null without the health permission, or when there is none), sex, birth date and preferred units, which set types count in your totals, records and muscle work (`countedSetTypes`: your own choice, made in the app; a left and a right set are one set, each training its own side), and your own privacy and sharing settings (read only). Body weight is what bodyweight moves count when a workout has none of its own. Show values to the user in their units.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    bodyMassKg: z.number().nullable(),
    statureM: z.number().nullable(),
    sex: z.string().nullable(),
    birthDate: z.string().nullable(),
    units: z.unknown(),
    countedSetTypes: z.array(z.string()),
    privacy: privacySettingsSchema,
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, tx) {
    const v = await profileView(tx);
    return { bodyMassKg: v.bodyMassKg, statureM: v.statureM, sex: v.profile.sex, birthDate: v.profile.birthDate, units: v.profile.units, countedSetTypes: [...countedSetTypes(v.profile.setCounts)], privacy: v.privacy };
  },
});

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };

export const updateProfile = defineCommand({
  name: 'update_profile',
  title: 'Change your profile',
  description: 'Changes your display name, picture, birth date, sex, units or which set types count. Only what is sent changes.',
  ...appOnly,
  input: z.strictObject({
    displayName: displayNameSchema.optional(),
    avatarPath: z.string().max(200).nullable().optional().describe('A path in the avatars bucket under your own folder (<uid>/…), or null to remove the picture.'),
    birthDate: birthDateSchema.optional(),
    sex: z.enum(SEXES).optional(),
    units: unitPrefsSchema.optional(),
    setCounts: z
      .partialRecord(z.enum(CHOOSABLE_SET_TYPES as [SetTypeId, ...SetTypeId[]]), z.boolean())
      .optional()
      .describe('Whether warm-ups, drop sets, sets to failure and cool-downs count; a type left out keeps its choice. Totals, charts and records of every workout follow it; medals already earned stay.'),
  }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `profile:${[...Object.keys(i).filter((k) => k !== 'setCounts'), ...Object.keys(i.setCounts ?? {}).map((k) => `count.${k}`)].sort().join(',')}`,
  async run(input, tx) {
    const cur = (await tx.aggregate('profile', {}))!;
    if (input.avatarPath && !input.avatarPath.startsWith(`${tx.owner}/`)) throw new CommandError('invalid', 'Your picture must be in your own folder', { path: ['avatarPath'] });
    await tx.put('profile', cur, {
      ...cur,
      displayName: input.displayName ?? cur.displayName,
      avatarPath: input.avatarPath !== undefined ? input.avatarPath : cur.avatarPath,
      birthDate: input.birthDate ?? cur.birthDate,
      sex: input.sex ?? cur.sex,
      units: input.units ? { system: input.units.system, custom: input.units.custom ?? {} } : cur.units,
      setCounts: { ...cur.setCounts, ...input.setCounts },
    });
    if (input.avatarPath !== undefined && cur.avatarPath && cur.avatarPath !== input.avatarPath)
      tx.effect({ kind: 'delete_storage', payload: { bucket: 'avatars', path: cur.avatarPath } });
    return { notices: [] };
  },
});

export const setUsername = defineCommand({
  name: 'set_username',
  title: 'Choose your username',
  description: 'Sets your username, once: it is unique and never changes.',
  actors: ['app'],
  runsOn: 'server',
  scopes: [],
  input: z.strictObject({ username: usernameSchema }),
  output: z.object({ username: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const cur = (await tx.aggregate('profile', {}))!;
    if (cur.username === input.username) return { username: cur.username, notices: [] };
    if (cur.username !== null) throw new CommandError('conflict', 'Your username cannot be changed', { path: ['username'], reason: 'username_locked' });
    tx.update('profiles', {}, { username: input.username });
    return { username: input.username, notices: [] };
  },
});

export const completeOnboarding = defineCommand({
  name: 'complete_onboarding',
  title: 'Finish onboarding',
  description:
    'Saves the last step (birth date, sex, the first weight and height) and marks onboarding done, all or nothing, once every step is: username, display name, birth date, sex, units, a weight and a height. Runs on the server, so the app opens only when it is really done.',
  actors: ['app'],
  runsOn: 'server',
  scopes: [],
  input: z.strictObject({
    birthDate: birthDateSchema,
    sex: z.enum(SEXES),
    measurements: z.array(measurementReading).max(10).describe('What was typed: a height and a weight, unless the account has them.'),
    at: happenedAt('When they were typed'),
  }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = (await tx.aggregate('profile', {}))!;
    if (cur.onboardedAt) return { notices: [] };
    const has = async (kind: 'weight' | 'height') => input.measurements.some((m) => m.kind === kind) || (await latestMeasurement(tx, kind)) !== null;
    const missing = [
      !cur.username && 'username',
      !cur.displayName && 'displayName',
      !(await has('height')) && 'height',
      !(await has('weight')) && 'weight',
    ].filter(Boolean) as string[];
    if (missing.length) throw new CommandError('invalid', `Finish every step first: ${missing.join(', ')}`, { path: [missing[0]!], reason: 'profile_incomplete', missing });
    await tx.put('profile', cur, { ...cur, birthDate: input.birthDate, sex: input.sex });
    if (input.measurements.length) await addMeasurements(tx, input.measurements, input, ['measurements']);
    tx.update('profiles', {}, { onboarded_at: tx.now });
    return { notices: [] };
  },
});

// ── privacy ───────────────────────────────────────────────────────────────────

const audiencesPatch = z.object(Object.fromEntries(PRIVACY_KINDS.map((k) => [k, z.enum(PRIVACY_KIND_AUDIENCES[k] as [Audience, ...Audience[]]).optional()]))).strict();
const notifyPatch = z.object(Object.fromEntries(SOCIAL_NOTIFICATION_KINDS.map((k) => [k, z.boolean().optional()]))).strict();

export const updatePrivacy = defineCommand({
  name: 'update_privacy',
  title: 'Change your privacy and sharing settings',
  description: 'Changes who sees what, search, copying, hidden weights, the leaderboard, push per kind and your bio. Only what is sent changes.',
  ...appOnly,
  input: z.strictObject({
    account: z.enum(['private', 'public']).optional(),
    discoverable: z.boolean().optional(),
    allowCopy: z.boolean().optional(),
    hideWeightsByDefault: z.boolean().optional(),
    leaderboard: z.boolean().optional(),
    audiences: audiencesPatch.optional(),
    notify: notifyPatch.optional(),
    bio: z.string().trim().max(SOCIAL_LIMITS.bioMax).optional(),
  }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) =>
    `privacy:${[...Object.keys(i).filter((k) => k !== 'audiences' && k !== 'notify'), ...Object.keys(i.audiences ?? {}).map((k) => `a.${k}`), ...Object.keys(i.notify ?? {}).map((k) => `n.${k}`)].sort().join(',')}`,
  async run(input, tx) {
    const cur = (await tx.aggregate('privacy', {}))!;
    const defined = <T extends object>(o: T | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined));
    await tx.put('privacy', cur, {
      ...cur,
      ...defined({ account: input.account, discoverable: input.discoverable, allowCopy: input.allowCopy, hideWeightsByDefault: input.hideWeightsByDefault, leaderboard: input.leaderboard, bio: input.bio }),
      audiences: { ...cur.audiences, ...defined(input.audiences) },
      notify: { ...cur.notify, ...defined(input.notify) },
    });
    return { notices: [] };
  },
});

export const PROFILE_COMMANDS = [getProfile, updateProfile, setUsername, completeOnboarding, updatePrivacy];
