/**
 * Your profile, onboarding, body weight and privacy (ADR 0048). Body weight is a weigh-in (lifestyle
 * B-1), never a profile field: onboarding asks for the first one, and workouts take theirs from the
 * latest at or before their start. Agents read the profile; only the app changes it. A username is
 * unique across accounts, so choosing one runs on the server only.
 */
import { z } from 'zod';
import type { BaseTx } from '../db/tx.ts';
import { ROW } from '../db/rows.gen.ts';
import { textInput } from '../db/limits.ts';
import { birthDateSchema, displayNameSchema, statureSchema, usernameSchema, SEXES } from '../profile.ts';
import { PRIVACY_KINDS, PRIVACY_KIND_AUDIENCES, SOCIAL_LIMITS, SOCIAL_NOTIFICATION_KINDS, privacySettingsSchema, type Audience } from '../social.ts';
import { CHOOSABLE_SET_TYPES, countedSetTypes, type SetTypeId } from '../set-types.ts';
import { ISSUED_AT_SKEW_MS } from '../sync.ts';
import { unitPrefsSchema } from '../units.ts';
import { happenedAt, isoTime, profileView } from './data.ts';
import { CommandError, checkVersion, defineCommand, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';

const doneOut = z.object({ notices: z.array(noticeSchema) });
const massKg = ROW.weigh_ins.shape.mass_kg.describe('Body weight in kg (20-400).');
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };

export const getProfile = defineCommand({
  name: 'get_profile',
  title: 'Get your profile',
  description:
    'Your body weight (kg, your latest weigh-in), height (m), sex, birth date and preferred units, which set types count in your totals, records and muscle work (`countedSetTypes`: your own choice, made in the app; a left and a right set are one set, each training its own side), and your own privacy and sharing settings (read only). Body weight is what bodyweight moves count when a workout has none of its own. Show values to the user in their units.',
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
    return { bodyMassKg: v.bodyMassKg, statureM: v.profile.statureM, sex: v.profile.sex, birthDate: v.profile.birthDate, units: v.profile.units, countedSetTypes: [...countedSetTypes(v.profile.setCounts)], privacy: v.privacy };
  },
});

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };

export const updateProfile = defineCommand({
  name: 'update_profile',
  title: 'Change your profile',
  description: 'Changes your display name, picture, birth date, sex, height, units or which set types count. Only what is sent changes.',
  ...appOnly,
  input: z.strictObject({
    displayName: displayNameSchema.optional(),
    avatarPath: z.string().max(200).nullable().optional().describe('A path in the avatars bucket under your own folder (<uid>/…), or null to remove the picture.'),
    birthDate: birthDateSchema.optional(),
    sex: z.enum(SEXES).optional(),
    statureM: statureSchema.optional(),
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
      statureM: input.statureM ?? cur.statureM,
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
    'Saves the last step (birth date, sex, height, a first weigh-in) and marks onboarding done, all or nothing, once every step is: username, display name, birth date, sex, height, units and a weigh-in. Runs on the server, so the app opens only when it is really done.',
  actors: ['app'],
  runsOn: 'server',
  scopes: [],
  // Every field optional: app build 9 (Dec 23) saves them with commands of their own first.
  input: z.strictObject({
    birthDate: birthDateSchema.optional(),
    sex: z.enum(SEXES).optional(),
    statureM: statureSchema.optional(),
    weighIn: z.strictObject({ massKg, at: happenedAt('When the user weighed') }).optional(),
  }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = (await tx.aggregate('profile', {}))!;
    if (cur.onboardedAt) return { notices: [] };
    const p = { ...cur, birthDate: input.birthDate ?? cur.birthDate, sex: input.sex ?? cur.sex, statureM: input.statureM ?? cur.statureM };
    const weighed = !!input.weighIn || (await tx.select('weigh_ins', {}, [], 1)).length > 0;
    const missing = [
      !p.username && 'username',
      !p.displayName && 'displayName',
      !p.birthDate && 'birthDate',
      !p.sex && 'sex',
      p.statureM == null && 'statureM',
      !weighed && 'weighIn',
    ].filter(Boolean) as string[];
    if (missing.length) throw new CommandError('invalid', `Finish every step first: ${missing.join(', ')}`, { path: [missing[0]!], reason: 'profile_incomplete', missing });
    await tx.put('profile', cur, p);
    if (input.weighIn) await addWeighIn(tx, { ...input.weighIn, method: 'manual', note: '' });
    tx.update('profiles', {}, { onboarded_at: tx.now });
    return { notices: [] };
  },
});

// ── weigh-ins ─────────────────────────────────────────────────────────────────

const weighInNote = textInput('weigh_ins', 'note');

async function manualSource(tx: BaseTx): Promise<string> {
  const [s] = await tx.select('data_sources', { kind: 'manual' }, [], 1);
  if (!s) throw new CommandError('internal', 'Your account has no manual data source');
  return s.id;
}

async function addWeighIn(tx: BaseTx, w: { at: string; massKg: number; method: 'scale' | 'manual' | 'estimate'; note: string }): Promise<string> {
  // A weigh-in may be as far ahead of the command's time as a phone's clock may be ahead of the server's.
  if (Date.parse(w.at) > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It is in the future (now is ${tx.now})`, { path: ['at'] });
  const id = tx.uuid();
  await tx.put('weigh_in', null, { id, at: w.at, massKg: w.massKg, method: w.method, sourceId: await manualSource(tx), externalId: null, note: w.note });
  return id;
}

export const logWeight = defineCommand({
  name: 'log_weight',
  title: 'Log your body weight',
  description: 'Adds a weigh-in (kg). Workouts take their body weight from the latest weigh-in at or before their start.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:body'],
  input: z.strictObject({
    massKg,
    at: happenedAt('When the user weighed'),
    method: z.enum(['scale', 'manual', 'estimate']).default('manual'),
    note: weighInNote.default(''),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({ weighIn: z.object({ id: z.string(), version: z.string() }), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const id = await addWeighIn(tx, input);
    return { weighIn: { id, version: tx.newVersion() }, notices: [] };
  },
});

async function weighInToChange(tx: BaseTx, id: string, version: string | undefined) {
  const w = await tx.aggregate('weigh_in', { id });
  if (!w) throw new CommandError('not_found', `No weigh-in with id ${id}`, { path: ['weighInId'], entity: 'weigh_in', id });
  await checkVersion(tx, 'weigh_ins', { id }, version, 'weigh_in');
  return w;
}

export const updateWeighIn = defineCommand({
  name: 'update_weigh_in',
  title: 'Fix a weigh-in',
  description: 'Changes a weigh-in. Only what is sent changes.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:body'],
  input: z.strictObject({ weighInId: z.uuid(), version: optionalVersionSchema, massKg: massKg.optional(), at: isoTime.optional(), note: weighInNote.optional(), idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await weighInToChange(tx, input.weighInId, input.version);
    await tx.put('weigh_in', cur, { ...cur, massKg: input.massKg ?? cur.massKg, at: input.at ?? cur.at, note: input.note ?? cur.note });
    return { notices: [] };
  },
});

export const deleteWeighIn = defineCommand({
  name: 'delete_weigh_in',
  title: 'Delete a weigh-in',
  description: 'Deletes a weigh-in. Workouts keep the body weight they took from it.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['write:body'],
  input: z.strictObject({ weighInId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const cur = await weighInToChange(tx, input.weighInId, input.version);
    tx.delete('weigh_ins', { id: cur.id });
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

export const PROFILE_COMMANDS = [getProfile, updateProfile, setUsername, completeOnboarding, logWeight, updateWeighIn, deleteWeighIn, updatePrivacy];
