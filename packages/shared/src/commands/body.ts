/**
 * Body commands (lifestyle B-1…B-7, 2.7, 2.11): body fat with its method, tape measurements, the
 * weight trend and rate (list_body), and, app only, cycle markers and progress photo records. Body
 * weight itself is a weigh-in (log_weight, profile.ts). Agents never read or write photos or cycle
 * markers (O-5): those commands are app-only and no command returns their rows.
 */
import { z } from 'zod';
import { addDays } from '../calendar.ts';
import { textInput } from '../db/limits.ts';
import type { BaseTx } from '../db/tx.ts';
import { MEASUREMENT_SITES, BODY_FAT_METHODS, PHOTO_POSES, CYCLE_FLOWS } from '../body.ts';
import { navyBodyFat } from '../body/navy.ts';
import { dailyWeights, trendChange, weightRate, weightTrend } from '../body/trend.ts';
import { preferredWeighIns, rankFor } from '../sources.ts';
import { ISSUED_AT_SKEW_MS } from '../sync.ts';
import { happenedAt, isoTime } from './data.ts';
import { CommandError, checkVersion, defineCommand, found, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';
import { calcBasis, dayOf, manualSourceId } from './lifestyle-data.ts';

const writes = { actors: ['app', 'agent'] as const, runsOn: 'both' as const, scopes: ['write:body'] as const };
const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const destructive = { ...write, destructiveHint: true };
const doneOut = z.object({ notices: z.array(noticeSchema) });
const day = z.iso.date();
const ref = z.object({ id: z.string(), version: z.string() });

function notFuture(tx: BaseTx, at: string, path: (string | number)[]) {
  if (Date.parse(at) > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It is in the future (now is ${tx.now})`, { path });
}

// ── body fat ──────────────────────────────────────────────────────────────────

const fraction = z.number().min(0.02).max(0.75).describe('Body fat as a fraction (0.18 = 18%), 2–75%.');
const bodyNote = textInput('body_fat_readings', 'note');

export const logBodyFat = defineCommand({
  name: 'log_body_fat',
  title: 'Log body fat',
  description: 'Adds a body-fat reading with the method it came from (scale, bia, dexa, calipers, navy, estimate): methods disagree by several points, so charts keep them apart.',
  ...writes,
  input: z.strictObject({ fraction, method: z.enum(BODY_FAT_METHODS), at: happenedAt('When it was measured'), note: bodyNote.default(''), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ reading: ref, notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const at = input.at;
    notFuture(tx, at, ['at']);
    const id = tx.uuid();
    await tx.put('body_fat_reading', null, { id, at, fraction: input.fraction, methodId: input.method, sourceId: await manualSourceId(tx), externalId: null, note: input.note });
    return { reading: { id, version: tx.newVersion() }, notices: [] };
  },
});

async function bodyFatToChange(tx: BaseTx, id: string, version: string | undefined) {
  const b = found(await tx.aggregate('body_fat_reading', { id }), 'body_fat_reading', id, ['readingId']);
  await checkVersion(tx, 'body_fat_readings', { id }, version, 'body_fat_reading');
  return b;
}

export const updateBodyFat = defineCommand({
  name: 'update_body_fat',
  title: 'Fix a body-fat reading',
  description: 'Changes a body-fat reading. Only what is sent changes.',
  ...writes,
  input: z.strictObject({ readingId: z.uuid(), version: optionalVersionSchema, fraction: fraction.optional(), method: z.enum(BODY_FAT_METHODS).optional(), at: isoTime.optional(), note: bodyNote.optional(), idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await bodyFatToChange(tx, input.readingId, input.version);
    if (input.at) notFuture(tx, input.at, ['at']);
    await tx.put('body_fat_reading', cur, { ...cur, fraction: input.fraction ?? cur.fraction, methodId: input.method ?? cur.methodId, at: input.at ?? cur.at, note: input.note ?? cur.note });
    return { notices: [] };
  },
});

export const deleteBodyFat = defineCommand({
  name: 'delete_body_fat',
  title: 'Delete a body-fat reading',
  description: 'Deletes a body-fat reading.',
  ...writes,
  input: z.strictObject({ readingId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    const cur = await bodyFatToChange(tx, input.readingId, input.version);
    tx.delete('body_fat_readings', { id: cur.id });
    return { notices: [] };
  },
});

// ── tape measurements ─────────────────────────────────────────────────────────

const siteIds = MEASUREMENT_SITES.map((s) => s.id) as [string, ...string[]];
const lengthM = z.number().gt(0).max(3).describe('Circumference in metres (38 cm = 0.38).');
const reading = z.strictObject({
  siteId: z.enum(siteIds),
  side: z.enum(['none', 'left', 'right']).default('none').describe('left or right for sided sites (upper arm, thigh, calf), else none.'),
  pose: z.enum(['none', 'relaxed', 'flexed']).default('none').describe('relaxed or flexed for the upper arm, else none.'),
  lengthM,
});

function checkShape(r: { siteId: string; side: string; pose: string }, path: (string | number)[]) {
  const site = MEASUREMENT_SITES.find((s) => s.id === r.siteId)!;
  if (site.sided !== (r.side !== 'none')) throw new CommandError('invalid', site.sided ? `${site.label} is measured left or right` : `${site.label} has no side`, { path: [...path, 'side'] });
  if (site.posed !== (r.pose !== 'none')) throw new CommandError('invalid', site.posed ? `${site.label} is measured relaxed or flexed` : `${site.label} has no pose`, { path: [...path, 'pose'] });
}

export const logMeasurements = defineCommand({
  name: 'log_measurements',
  title: 'Log tape measurements',
  description: 'Adds a round of tape measurements (one or more sites) at one time. Sites: ' + MEASUREMENT_SITES.map((s) => `${s.id}${s.sided ? ' (left/right)' : ''}${s.posed ? ' (relaxed/flexed)' : ''}`).join(', ') + '.',
  ...writes,
  input: z.strictObject({ readings: z.array(reading).min(1).max(30), at: happenedAt('When they were measured'), note: textInput('circumference_readings', 'note').default(''), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ readings: z.array(ref), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const at = input.at;
    notFuture(tx, at, ['at']);
    const sourceId = await manualSourceId(tx);
    const out = [];
    for (const [i, r] of input.readings.entries()) {
      checkShape(r, ['readings', i]);
      const id = tx.uuid();
      await tx.put('circumference_reading', null, { id, at, siteId: r.siteId, side: r.side, pose: r.pose, lengthM: r.lengthM, sourceId, note: input.note });
      out.push({ id, version: tx.newVersion() });
    }
    return { readings: out, notices: [] };
  },
});

async function measurementToChange(tx: BaseTx, id: string, version: string | undefined) {
  const c = found(await tx.aggregate('circumference_reading', { id }), 'circumference_reading', id, ['readingId']);
  await checkVersion(tx, 'circumference_readings', { id }, version, 'circumference_reading');
  return c;
}

export const updateMeasurement = defineCommand({
  name: 'update_measurement',
  title: 'Fix a tape measurement',
  description: 'Changes one measurement’s length, time or note.',
  ...writes,
  input: z.strictObject({ readingId: z.uuid(), version: optionalVersionSchema, lengthM: lengthM.optional(), at: isoTime.optional(), note: textInput('circumference_readings', 'note').optional(), idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await measurementToChange(tx, input.readingId, input.version);
    if (input.at) notFuture(tx, input.at, ['at']);
    await tx.put('circumference_reading', cur, { ...cur, lengthM: input.lengthM ?? cur.lengthM, at: input.at ?? cur.at, note: input.note ?? cur.note });
    return { notices: [] };
  },
});

export const deleteMeasurement = defineCommand({
  name: 'delete_measurement',
  title: 'Delete a tape measurement',
  description: 'Deletes one measurement.',
  ...writes,
  input: z.strictObject({ readingId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    const cur = await measurementToChange(tx, input.readingId, input.version);
    tx.delete('circumference_readings', { id: cur.id });
    return { notices: [] };
  },
});

// ── reading body data ─────────────────────────────────────────────────────────

const LIST_MAX_DAYS = 366;

export const listBody = defineCommand({
  name: 'list_body',
  title: 'List body data',
  description:
    'Weigh-ins (one per step on the scale when two sources report it), the smoothed weight trend, the weekly rate over the user’s window (14 or 28 days) with its 80% range, the change over the range, body-fat readings with their methods, tape measurements, imported composition (lean, bone, water mass in kg, BMR in W) and a US Navy estimate from the latest neck, waist and hip measurements (labelled an estimate). Up to 366 days.',
  actors: ['app', 'agent'],
  runsOn: 'both',
  scopes: ['read:health'],
  input: z.strictObject({ fromDay: day, toDay: day }),
  output: z.object({
    weighIns: z.array(z.object({ id: z.string(), version: z.string(), at: z.string(), massKg: z.number(), method: z.string(), sourceId: z.string(), note: z.string() })),
    trend: z.array(z.object({ day: z.string(), massKg: z.number(), trendKg: z.number() })),
    rate: z.object({ kgPerWeek: z.number(), lowKgPerWeek: z.number(), highKgPerWeek: z.number(), days: z.number(), windowDays: z.number() }).nullable(),
    trendChangeKg: z.number().nullable(),
    bodyFat: z.array(z.object({ id: z.string(), version: z.string(), at: z.string(), fraction: z.number(), method: z.string(), note: z.string() })),
    measurements: z.array(z.object({ id: z.string(), version: z.string(), at: z.string(), siteId: z.string(), side: z.string(), pose: z.string(), lengthM: z.number(), note: z.string() })),
    composition: z.array(z.object({ at: z.string(), kind: z.string(), value: z.number() })),
    navyEstimate: z.object({ fraction: z.number(), basis: z.string(), note: z.string() }).nullable(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    if (input.toDay < input.fromDay) throw new CommandError('invalid', 'toDay is before fromDay', { path: ['toDay'] });
    if (input.toDay > addDays(input.fromDay, LIST_MAX_DAYS - 1)) throw new CommandError('invalid', `At most ${LIST_MAX_DAYS} days`, { path: ['toDay'] });
    const settings = await tx.aggregate('lifestyle_settings', {});
    const window = settings?.rateWindowDays ?? 14;
    // The rate window reaches before fromDay so the first days of the range have a rate.
    const span = { gte: addDays(input.fromDay, -(window - 1)), lte: input.toDay };
    const [weighIns, fat, tape, comp, sources] = await Promise.all([
      tx.aggregateList('weigh_in', { day: span }, [['at', 'asc'], ['id', 'asc']]),
      tx.aggregateList('body_fat_reading', { day: { gte: input.fromDay, lte: input.toDay } }, [['at', 'asc'], ['id', 'asc']]),
      tx.aggregateList('circumference_reading', { day: { gte: input.fromDay, lte: input.toDay } }, [['at', 'asc'], ['id', 'asc']]),
      tx.select('body_composition_readings', { day: { gte: input.fromDay, lte: input.toDay } }, [['at', 'asc']]),
      tx.select('data_sources', {}, [['seq', 'asc']]),
    ]);
    const shown = preferredWeighIns(
      weighIns.map((w) => ({ ...w.value, version: String(w.root.version) })),
      rankFor('weight', settings?.sourcePreferences ?? [], sources.map((s) => ({ id: String(s.id), kind: String(s.kind) }))),
    ).shown;
    const days = dailyWeights(shown.map((w) => ({ day: dayOf(w.at), at: w.at, massKg: w.massKg })));
    const trend = weightTrend(days);
    const inRange = (d: string) => d >= input.fromDay && d <= input.toDay;
    // Navy estimate from the latest of each needed site (B-3), labelled an estimate.
    let navyEstimate = null;
    const basis = await calcBasis(tx);
    const profile = await tx.aggregate('profile', {});
    if (basis && profile?.statureM) {
      const latest = (site: string) => [...tape].reverse().find((t) => t.value.siteId === site)?.value.lengthM;
      const f = navyBodyFat({ basis, heightM: profile.statureM, neckM: latest('neck') ?? NaN, waistM: latest(basis === 'male' ? 'waist_navel' : 'waist_narrowest') ?? NaN, hipsM: latest('hips') });
      if (f != null) navyEstimate = { fraction: f, basis, note: 'US Navy circumference estimate (Hodgdon & Beckett 1984); an estimate, not a measurement' };
    }
    return {
      weighIns: shown.filter((w) => inRange(dayOf(w.at))).map((w) => ({ id: w.id, version: w.version, at: w.at, massKg: w.massKg, method: w.method, sourceId: w.sourceId, note: w.note })),
      trend: trend.filter((t) => inRange(t.day)),
      rate: weightRate(days, input.toDay, window),
      trendChangeKg: trendChange(trend.filter((t) => t.day <= input.toDay), input.fromDay),
      bodyFat: fat.map((b) => ({ id: b.value.id, version: String(b.root.version), at: b.value.at, fraction: b.value.fraction, method: b.value.methodId, note: b.value.note })),
      measurements: tape.map((c) => ({ id: c.value.id, version: String(c.root.version), at: c.value.at, siteId: c.value.siteId, side: c.value.side, pose: c.value.pose, lengthM: c.value.lengthM, note: c.value.note })),
      composition: comp.map((c) => ({ at: c.at, kind: c.kind_id, value: c.value })),
      navyEstimate,
    };
  },
});

// ── app only: cycle markers and progress photos ───────────────────────────────

export const logCycleMarker = defineCommand({
  name: 'log_cycle_marker',
  title: 'Mark a period day',
  description: 'Marks a day with a period flow (B-7). Private: agents never read or write these.',
  ...appOnly,
  input: z.strictObject({ day, flow: z.enum(CYCLE_FLOWS) }),
  output: z.object({ id: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const sourceId = await manualSourceId(tx);
    const [existing] = await tx.aggregates('cycle_marker', { day: input.day, source_id: sourceId });
    const id = existing?.id ?? tx.uuid();
    await tx.put('cycle_marker', existing ?? null, { id, day: input.day, flowId: input.flow, sourceId, externalId: null });
    return { id, notices: [] };
  },
});

export const deleteCycleMarker = defineCommand({
  name: 'delete_cycle_marker',
  title: 'Remove a period mark',
  description: 'Removes a cycle marker.',
  ...appOnly,
  input: z.strictObject({ markerId: z.uuid() }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    found(await tx.aggregate('cycle_marker', { id: input.markerId }), 'cycle_marker', input.markerId, ['markerId']);
    tx.delete('cycle_markers', { id: input.markerId });
    return { notices: [] };
  },
});

export const recordBodyPhoto = defineCommand({
  name: 'record_body_photo',
  title: 'Record an uploaded progress photo',
  description: 'Records a progress photo once its encrypted upload to the private bucket succeeded (B-4, O-6 (b)). The bytes never pass through a command.',
  ...appOnly,
  input: z.strictObject({ photoId: z.uuid(), at: isoTime, pose: z.enum(PHOTO_POSES), width: z.number().int().min(1).max(20000), height: z.number().int().min(1).max(20000), keyId: z.string().min(1).max(80) }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    notFuture(tx, input.at, ['at']);
    // Every photo is sealed with the one key the account names (set_photo_key): one sealed with
    // another (a second phone's own key) could never be opened by the others, so it is refused.
    const [key] = await tx.select('photo_keys', {}, [], 1);
    if (key?.key_id !== input.keyId)
      throw new CommandError('invalid', key ? 'This photo is sealed with a photo key that isn’t your account’s. Enter your recovery phrase on this phone.' : 'Set up your photo key first.', { path: ['keyId'] });
    const cur = await tx.aggregate('body_photo', { id: input.photoId });
    await tx.put('body_photo', cur, { id: input.photoId, at: input.at, poseId: input.pose, width: input.width, height: input.height, keyId: input.keyId });
    return { notices: [] };
  },
});

export const setPhotoKey = defineCommand({
  name: 'set_photo_key',
  title: 'Name the photo key',
  description:
    'Records which key the user’s progress photos are sealed with (O-6 (b)), once, from the phone that made it: another phone then restores that key from its recovery phrase instead of making a second one. The phone keeps the key only once a sync shows the account naming it. The key itself never leaves the phone.',
  ...appOnly,
  input: z.strictObject({ keyId: z.string().min(1).max(80) }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const [cur] = await tx.select('photo_keys', {}, [], 1);
    if (cur?.key_id === input.keyId) return { notices: [] };
    if (cur) throw new CommandError('conflict', 'Your account already has a photo key: enter its recovery phrase on this phone.', { path: ['keyId'] });
    tx.insert('photo_keys', { key_id: input.keyId, created_at: tx.now });
    return { notices: [] };
  },
});

export const deleteBodyPhoto = defineCommand({
  name: 'delete_body_photo',
  title: 'Delete a progress photo',
  description: 'Deletes a progress photo and its object in the private bucket.',
  ...appOnly,
  input: z.strictObject({ photoId: z.uuid() }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    found(await tx.aggregate('body_photo', { id: input.photoId }), 'body_photo', input.photoId, ['photoId']);
    tx.delete('body_photos', { id: input.photoId });
    tx.effect({ kind: 'delete_storage', payload: { bucket: 'body-photos', path: `${tx.owner}/${input.photoId}.jpg` } });
    return { notices: [] };
  },
});

export const BODY_COMMANDS = [logBodyFat, updateBodyFat, deleteBodyFat, logMeasurements, updateMeasurement, deleteMeasurement, listBody, logCycleMarker, deleteCycleMarker, setPhotoKey, recordBodyPhoto, deleteBodyPhoto];
