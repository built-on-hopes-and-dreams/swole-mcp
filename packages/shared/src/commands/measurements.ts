/**
 * Body measurement commands (ADR 0073, lifestyle B-1, B-2): weight, height and the tape sites are one
 * thing, a reading of a kind at a time (BODY_MEASUREMENTS), so they are logged, fixed and deleted the
 * same way. `log_weight` is the one-number form of `log_measurements` for the reading people take most.
 */
import { z } from 'zod';
import { BODY_MEASUREMENTS, measurementInRange, measurementKind, measurementUnit, type MeasurementKindId } from '../body.ts';
import type { BodyMeasurement } from '../db/aggregates.ts';
import { textInput } from '../db/limits.ts';
import type { BaseTx } from '../db/tx.ts';
import { ISSUED_AT_SKEW_MS } from '../sync.ts';
import { formatSI, resolveUnits } from '../units.ts';
import { happenedAt, isoTime } from './data.ts';
import { CommandError, checkVersion, defineCommand, found, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';
import { requireHealthDataConsent } from './health.ts';
import { manualSourceId } from './lifestyle-data.ts';

const writes = { actors: ['app', 'agent'] as const, runsOn: 'both' as const, scopes: ['write:body'] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const doneOut = z.object({ notices: z.array(noticeSchema) });
const ref = z.object({ id: z.string(), version: z.string() });
const note = textInput('body_measurements', 'note');
const method = z.enum(['scale', 'manual', 'estimate']);

export const measurementReading = z.strictObject({
  kind: z.enum(BODY_MEASUREMENTS.map((m) => m.id) as [MeasurementKindId, ...MeasurementKindId[]]),
  side: z.enum(['none', 'left', 'right']).default('none').describe('left or right for the upper arm, thigh and calf, else none.'),
  pose: z.enum(['none', 'relaxed', 'flexed']).default('none').describe('relaxed or flexed for the upper arm, else none.'),
  value: z.number().describe('kg for weight, metres for everything else (178 cm = 1.78).'),
});
type Reading = z.output<typeof measurementReading>;

const metric = resolveUnits(null);
const inWords = (kind: string, si: number) => formatSI(measurementUnit(kind, metric), si);

function checkValue(kind: string, value: number, path: (string | number)[]) {
  const k = measurementKind(kind);
  if (!measurementInRange(kind, value)) throw new CommandError('invalid', `${k.label} is between ${inWords(kind, k.min)} and ${inWords(kind, k.max)}`, { path });
}

function checkReading(r: Reading, path: (string | number)[]) {
  const k = measurementKind(r.kind);
  if (k.sided !== (r.side !== 'none')) throw new CommandError('invalid', k.sided ? `${k.label} is measured left or right` : `${k.label} has no side`, { path: [...path, 'side'] });
  if (k.posed !== (r.pose !== 'none')) throw new CommandError('invalid', k.posed ? `${k.label} is measured relaxed or flexed` : `${k.label} has no pose`, { path: [...path, 'pose'] });
  checkValue(r.kind, r.value, [...path, 'value']);
}

/** Kept as health data (the notice comes first): all but the weight and height workouts and targets need. */
const isHealthMeasurement = (kind: string): boolean => !measurementKind(kind).essential;

/** Adds one round of readings, all of one time, and returns their ids in order. */
export async function addMeasurements(tx: BaseTx, readings: readonly Reading[], o: { at: string; method?: z.infer<typeof method>; note?: string }, path: (string | number)[] = ['readings']): Promise<string[]> {
  // As far ahead of the command's time as a phone's clock may be ahead of the server's.
  if (Date.parse(o.at) > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It is in the future (now is ${tx.now})`, { path: ['at'] });
  readings.forEach((r, i) => checkReading(r, [...path, i]));
  if (readings.some((r) => isHealthMeasurement(r.kind))) await requireHealthDataConsent(tx);
  const sourceId = await manualSourceId(tx);
  const ids: string[] = [];
  for (const r of readings) {
    const id = tx.uuid();
    await tx.put('body_measurement', null, { id, at: o.at, ...r, method: o.method ?? 'manual', sourceId, externalId: null, note: o.note ?? '' });
    ids.push(id);
  }
  return ids;
}

export const logWeight = defineCommand({
  name: 'log_weight',
  title: 'Log your body weight',
  description: 'Adds a weigh-in (kg). Workouts take their body weight from the latest weigh-in at or before their start.',
  ...writes,
  input: z.strictObject({
    massKg: z.number().min(measurementKind('weight').min).max(measurementKind('weight').max).describe('Body weight in kg (20-400).'),
    at: happenedAt('When the user weighed'),
    method: method.default('manual'),
    note: note.default(''),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({ weighIn: ref, notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const [id] = await addMeasurements(tx, [{ kind: 'weight', side: 'none', pose: 'none', value: input.massKg }], input);
    return { weighIn: { id: id!, version: tx.newVersion() }, notices: [] };
  },
});

export const logMeasurements = defineCommand({
  name: 'log_measurements',
  title: 'Log body measurements',
  description:
    'Adds a round of body measurements (one or more) at one time. Kinds: ' +
    BODY_MEASUREMENTS.map((k) => `${k.id}${k.quantity === 'body_mass' ? ' (kg)' : ''}${k.sided ? ' (left/right)' : ''}${k.posed ? ' (relaxed/flexed)' : ''}`).join(', ') +
    '. All but weight are in metres.',
  ...writes,
  input: z.strictObject({ readings: z.array(measurementReading).min(1).max(30), at: happenedAt('When they were measured'), note: note.default(''), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ readings: z.array(ref), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const ids = await addMeasurements(tx, input.readings, input);
    return { readings: ids.map((id) => ({ id, version: tx.newVersion() })), notices: [] };
  },
});

async function toChange(tx: BaseTx, id: string, version: string | undefined): Promise<BodyMeasurement> {
  const m = found(await tx.aggregate('body_measurement', { id }), 'body_measurement', id, ['readingId']);
  await checkVersion(tx, 'body_measurements', { id }, version, 'body_measurement');
  return m;
}

export const updateMeasurement = defineCommand({
  name: 'update_measurement',
  title: 'Fix a body measurement',
  description: 'Changes one measurement’s value (kg for a weigh-in, metres for the rest), time or note. Only what is sent changes.',
  ...writes,
  input: z.strictObject({ readingId: z.uuid(), version: optionalVersionSchema, value: measurementReading.shape.value.optional(), at: isoTime.optional(), note: note.optional(), idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await toChange(tx, input.readingId, input.version);
    if (isHealthMeasurement(cur.kind)) await requireHealthDataConsent(tx);
    if (input.value !== undefined) checkValue(cur.kind, input.value, ['value']);
    if (input.at && Date.parse(input.at) > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It is in the future (now is ${tx.now})`, { path: ['at'] });
    await tx.put('body_measurement', cur, { ...cur, value: input.value ?? cur.value, at: input.at ?? cur.at, note: input.note ?? cur.note });
    return { notices: [] };
  },
});

export const deleteMeasurement = defineCommand({
  name: 'delete_measurement',
  title: 'Delete a body measurement',
  description: 'Deletes one measurement (a weigh-in, a height or a tape reading). Workouts keep the body weight they took from a weigh-in.',
  ...writes,
  input: z.strictObject({ readingId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const cur = await toChange(tx, input.readingId, input.version);
    tx.delete('body_measurements', { id: cur.id });
    return { notices: [] };
  },
});

export const MEASUREMENT_COMMANDS = [logWeight, logMeasurements, updateMeasurement, deleteMeasurement];
