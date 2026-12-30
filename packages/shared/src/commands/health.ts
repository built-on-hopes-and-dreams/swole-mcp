/**
 * Health store imports and consents (lifestyle 2.8 "Health Connect importer", 2.12 DPDP, ADR 0054).
 * Imports are written by one app-only command, `import_health_records`, run on the phone and pushed
 * like any change: each record lands in the same table and aggregate a manual entry does (weigh-ins,
 * body fat, composition, sleep sessions, step counts, cycle markers), under its own data source (the
 * writing app) with the platform's record id as `external_id`, so a second import of a record is the
 * same row and a record deleted at its source is deleted here. Agents never call it: an agent's entry
 * names the account's manual source.
 */
import { z } from 'zod';
import type { BaseTx } from '../db/tx.ts';
import { isoAtOffset, offsetOf } from '../db/time.ts';
import type { BodyMeasurement } from '../db/aggregates.ts';
import type { SleepSession } from '../db/lifestyle-aggregates.ts';
import { HEALTH_PLATFORMS, importDeletionSchema, importProblem, importRecordSchema, importRowParts, type HealthPlatformId, type ImportKind, type ImportRecord } from '../health.ts';
import { measurementKind } from '../body.ts';
import { CONSENT_PURPOSES, CONSENT_NOTICES, consentHolds } from '../consents.ts';
import { IMPORT } from '../lifestyle-constants.ts';
import { CommandError, defineCommand, noticeSchema } from './define.ts';
import { removeSleep, settleMain } from './sleep.ts';

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };

/** The data source of an app on a platform: `uuidv5(owner, platform, package)`, made the first time it writes. */
export async function healthSource(tx: BaseTx, platform: HealthPlatformId, packageName: string, label: string): Promise<string> {
  const id = tx.derivedId(tx.owner, platform, packageName);
  await tx.insertIfAbsent('data_sources', { id, kind: platform, package_name: packageName, label: label.slice(0, 80) || packageName.slice(0, 80) });
  return id;
}

/** The ids of a platform's sources (a deletion names the record, not the app it came from). */
async function platformSources(tx: BaseTx, platform: HealthPlatformId): Promise<{ id: string; package_name: string | null }[]> {
  return (await tx.select('data_sources', { kind: platform })).map((s) => ({ id: s.id, package_name: s.package_name }));
}

type Outcome = 'inserted' | 'updated' | 'unchanged' | 'skipped';

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** A time as the aggregates read it back (milliseconds, its own offset), so an unchanged record compares equal. */
const asStored = (iso: string) => isoAtOffset(iso, offsetOf(iso));

async function importOne(tx: BaseTx, r: ImportRecord, sourceId: string, cycleOn: boolean): Promise<Outcome> {
  const idFor = (kind: ImportKind, ext: string) => tx.derivedId(...importRowParts(sourceId, kind, ext));
  switch (r.kind) {
    case 'weight': {
      const [row] = await tx.select('body_measurements', { source_id: sourceId, external_id: r.externalId }, [], 1);
      const cur = row ? await tx.aggregate('body_measurement', { id: row.id }) : null;
      const next: BodyMeasurement = { id: cur?.id ?? idFor('weight', r.externalId), at: asStored(r.at), kind: 'weight', side: 'none', pose: 'none', value: r.massKg, method: r.method, sourceId, externalId: r.externalId, note: cur?.note ?? '' };
      if (cur && sameJson(cur, next)) return 'unchanged';
      await tx.put('body_measurement', cur, next);
      return cur ? 'updated' : 'inserted';
    }
    case 'body_fat': {
      const [row] = await tx.select('body_fat_readings', { source_id: sourceId, external_id: r.externalId }, [], 1);
      const cur = row ? await tx.aggregate('body_fat_reading', { id: row.id }) : null;
      const next = { id: cur?.id ?? idFor('body_fat', r.externalId), at: asStored(r.at), fraction: r.fraction, methodId: r.method, sourceId, externalId: r.externalId, note: cur?.note ?? '' };
      if (cur && sameJson(cur, next)) return 'unchanged';
      await tx.put('body_fat_reading', cur, next);
      return cur ? 'updated' : 'inserted';
    }
    case 'composition': {
      const [row] = await tx.select('body_composition_readings', { source_id: sourceId, external_id: r.externalId }, [], 1);
      const patch = { at: r.at, utc_offset_min: offsetOf(r.at), kind_id: r.composition, value: r.value };
      if (!row) {
        tx.insert('body_composition_readings', { id: idFor('composition', r.externalId), ...patch, source_id: sourceId, external_id: r.externalId });
        return 'inserted';
      }
      if (Date.parse(row.at) === Date.parse(r.at) && row.utc_offset_min === patch.utc_offset_min && row.kind_id === r.composition && row.value === r.value) return 'unchanged';
      tx.update('body_composition_readings', { id: row.id }, patch);
      return 'updated';
    }
    case 'sleep': {
      const [row] = await tx.select('sleep_sessions', { source_id: sourceId, external_id: r.externalId }, [], 1);
      const cur = row ? await tx.aggregate('sleep_session', { id: row.id }) : null;
      const next: SleepSession = {
        id: cur?.id ?? idFor('sleep', r.externalId),
        startAt: asStored(r.startAt),
        endAt: asStored(r.endAt),
        isMain: cur?.isMain ?? true,
        mainMarkedByUser: cur?.mainMarkedByUser ?? false,
        // A wearable's session is its time in bed; the sleep period runs from the first to the last sleep stage.
        inBedAt: asStored(r.startAt),
        outOfBedAt: asStored(r.endAt),
        reported: { trySleepAt: null, awakenings: null, awakeS: null },
        segments: (r.segments.length ? r.segments : [{ start: r.startAt, end: r.endAt, stage: 'asleep' }])
          .map((g) => ({ start: new Date(g.start).toISOString(), end: new Date(g.end).toISOString(), stage: g.stage as SleepSession['segments'][number]['stage'] }))
          .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
        vitals: r.vitals.map((v) => ({ vitalId: v.vitalId, value: v.value, method: 'computed_from_samples' as const })).sort((a, b) => a.vitalId.localeCompare(b.vitalId)),
        // The user's own tags and removals stay on a night its source rewrites.
        tags: cur?.tags ?? [],
        sourceId,
        externalId: r.externalId,
      };
      if (cur && sameJson({ ...cur, isMain: true }, { ...next, isMain: true })) return 'unchanged';
      await settleMain(tx, next, cur);
      return cur ? 'updated' : 'inserted';
    }
    case 'steps': {
      const [row] = await tx.select('step_counts', { day: r.day, source_id: sourceId }, [], 1);
      if (!row) {
        tx.insert('step_counts', { day: r.day, source_id: sourceId, steps: r.steps });
        return 'inserted';
      }
      if (row.steps === r.steps) return 'unchanged';
      tx.update('step_counts', { day: r.day, source_id: sourceId }, { steps: r.steps });
      return 'updated';
    }
    case 'cycle': {
      // Cycle markers are imported only while the user keeps them (B-7, off by default).
      if (!cycleOn) return 'skipped';
      const [byExt] = await tx.select('cycle_markers', { source_id: sourceId, external_id: r.externalId }, [], 1);
      const [byDay] = byExt ? [byExt] : await tx.select('cycle_markers', { day: r.day, source_id: sourceId }, [], 1);
      const cur = byDay ? await tx.aggregate('cycle_marker', { id: byDay.id }) : null;
      const next = { id: cur?.id ?? idFor('cycle', r.externalId), day: r.day, flowId: r.flow, sourceId, externalId: r.externalId };
      if (cur && sameJson(cur, next)) return 'unchanged';
      // One marker per day and source (a unique index): a second record of that day replaces the first.
      if (cur && cur.day !== r.day) {
        const [clash] = await tx.select('cycle_markers', { day: r.day, source_id: sourceId }, [], 1);
        if (clash && clash.id !== cur.id) tx.delete('cycle_markers', { id: clash.id });
      }
      await tx.put('cycle_marker', cur, next);
      return cur ? 'updated' : 'inserted';
    }
  }
}

const TABLE_OF: Record<Exclude<ImportKind, 'steps'>, 'body_measurements' | 'body_fat_readings' | 'body_composition_readings' | 'sleep_sessions' | 'cycle_markers'> = {
  weight: 'body_measurements',
  body_fat: 'body_fat_readings',
  composition: 'body_composition_readings',
  sleep: 'sleep_sessions',
  cycle: 'cycle_markers',
};

export const importHealthRecords = defineCommand({
  name: 'import_health_records',
  title: 'Import from a health store',
  description:
    'Writes records read from Health Connect or Apple Health: weigh-ins, body fat, composition, sleep sessions with stages and vitals, daily steps and cycle markers, each under its writing app as a data source and keyed by the platform record id (a second import is the same row; a changed record updates it). Deletions remove what a source deleted (steps: a day counted again names the apps whose count this phone imported and no longer finds, with that count; a row goes only while it still holds it, so another phone’s counts stay). App only.',
  ...appOnly,
  input: z.strictObject({
    platform: z.enum(HEALTH_PLATFORMS),
    /** Each app's label, by package name (Health Connect gives none, Apple Health gives the source's name). */
    origins: z.array(z.strictObject({ packageName: z.string().min(1).max(200), label: z.string().min(1).max(80) })).max(IMPORT.batchRecords),
    records: z.array(importRecordSchema).max(IMPORT.batchRecords),
    deletions: z.array(importDeletionSchema).max(IMPORT.batchRecords).default([]),
  }),
  output: z.object({ inserted: z.number(), updated: z.number(), unchanged: z.number(), skipped: z.number(), deleted: z.number(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    // Nothing is imported from a health store without the consent to linking it (DPDP; withdraw_consent says so).
    const [linked] = await tx.select('consents', { purpose: 'health_connect', withdrawn_at: null }, [], 1);
    if (!linked) throw new CommandError('forbidden', 'Link the health store again and agree to its notice first: its consent was not given or was withdrawn.', { consent: 'health_connect' });
    const counts = { inserted: 0, updated: 0, unchanged: 0, skipped: 0, deleted: 0 };
    const labels = new Map(input.origins.map((o) => [o.packageName, o.label]));
    const settings = await tx.aggregate('lifestyle_settings', {});
    for (const [i, r] of input.records.entries()) {
      const problem = importProblem(r, tx.now);
      if (problem) throw new CommandError('invalid', problem, { path: ['records', i] });
      const sourceId = await healthSource(tx, input.platform, r.origin, labels.get(r.origin) ?? r.origin);
      counts[await importOne(tx, r, sourceId, !!settings?.cycleMarkersEnabled)]++;
    }
    if (input.deletions.length) {
      const sources = await platformSources(tx, input.platform);
      for (const d of input.deletions) {
        if (!sources.length) break;
        if (d.kind === 'steps' && 'day' in d) {
          // The day was counted again in full on the phone that imported these apps' counts, and they are gone there: each row goes while it still holds the count that phone wrote.
          for (const g of d.gone) {
            const s = sources.find((x) => x.package_name === g.origin);
            if (!s) continue;
            const [row] = await tx.select('step_counts', { day: d.day, source_id: s.id }, [], 1);
            if (!row || row.steps !== g.steps) continue;
            tx.delete('step_counts', { day: d.day, source_id: s.id });
            counts.deleted++;
          }
          continue;
        }
        const table = TABLE_OF[d.kind as Exclude<ImportKind, 'steps'>];
        const [row] = await tx.select(table, { source_id: { in: sources.map((s) => s.id) }, external_id: (d as { externalId: string }).externalId }, [], 1);
        if (!row) continue;
        if (table === 'sleep_sessions') await removeSleep(tx, (await tx.aggregate('sleep_session', { id: row.id }))!);
        else tx.delete(table, { id: row.id });
        counts.deleted++;
      }
    }
    return { ...counts, notices: [] };
  },
});

// ── consents (DPDP, lifestyle 2.12) ───────────────────────────────────────────

export const giveConsent = defineCommand({
  name: 'give_consent',
  title: 'Record a consent',
  description: 'Records that the user agreed to a notice (DPDP Act 2023): health data at first lifestyle use, Health Connect or Apple Health at linking. A newer notice replaces the one agreed before. App only.',
  ...appOnly,
  input: z.strictObject({ purpose: z.enum(CONSENT_PURPOSES), noticeVersion: z.string().min(1).max(40) }),
  output: z.object({ consentId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    // What the user agreed to is the text they were shown: a consent given offline to the same notice in earlier words is as good (consentHolds).
    if (!consentHolds(input.purpose, input.noticeVersion)) throw new CommandError('invalid', `The ${input.purpose} notice is version ${CONSENT_NOTICES[input.purpose].version}`, { path: ['noticeVersion'] });
    const [open] = await tx.select('consents', { purpose: input.purpose, withdrawn_at: null }, [], 1);
    if (open?.notice_version === input.noticeVersion) return { consentId: open.id, notices: [] };
    if (open) tx.update('consents', { id: open.id }, { withdrawn_at: tx.now });
    const id = tx.uuid();
    tx.insert('consents', { id, purpose: input.purpose, notice_version: input.noticeVersion, granted_at: tx.now, withdrawn_at: null });
    return { consentId: id, notices: [] };
  },
});

export const withdrawConsent = defineCommand({
  name: 'withdraw_consent',
  title: 'Withdraw a consent',
  description: 'Withdraws a consent the user gave (DPDP Act 2023). Nothing is imported from a health store without its consent. App only.',
  ...appOnly,
  input: z.strictObject({ purpose: z.enum(CONSENT_PURPOSES) }),
  output: z.object({ notices: z.array(noticeSchema) }),
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const [open] = await tx.select('consents', { purpose: input.purpose, withdrawn_at: null }, [], 1);
    if (open) tx.update('consents', { id: open.id }, { withdrawn_at: tx.now });
    return { notices: [] };
  },
});

export const HEALTH_COMMANDS = [importHealthRecords, giveConsent, withdrawConsent];

/**
 * Commands that record food, body and sleep data (DPDP, lifestyle X-7): each needs the user's open
 * consent to the health-data notice, from the app or an agent alike, so after a withdrawal nothing more
 * is recorded. Reading, deleting (erasing is the user's right), settings and meal slots are not here.
 * Body measurements ask by kind (measurements.ts): a weight and a height are also what workouts and
 * targets use (O-13) and onboarding asks for them, so only the tape sites need the consent.
 */
export const HEALTH_DATA_WRITES: ReadonlySet<string> = new Set([
  'create_food', 'update_food', 'restore_food', 'apply_food_to_past', 'log_food', 'update_food_entry', 'copy_meal', 'copy_day',
  'create_saved_meal', 'update_saved_meal', 'log_saved_meal', 'create_stack', 'update_stack', 'log_stack', 'set_day_status', 'log_water',
  'set_nutrition_plan', 'confirm_nutrition_plan',
  'log_body_fat', 'update_body_fat', 'log_cycle_marker', 'record_body_photo',
  'log_sleep', 'update_sleep', 'log_sleep_checkin',
  'import_health_records',
]);

/**
 * The rows those commands record. An undo that brings such a row back or puts its old values back
 * records health data again, so it needs the same consent (undo_change); one that only deletes them doesn't.
 * A body measurement counts by its kind (`isHealthRow`).
 */
export const HEALTH_DATA_TABLES: ReadonlySet<string> = new Set([
  'foods', 'food_revisions', 'recipe_ingredients', 'food_portions', 'saved_meals', 'saved_meal_items', 'daily_stacks', 'daily_stack_items',
  'food_entries', 'food_entry_quick_values', 'nutrition_plans', 'nutrition_plan_targets', 'nutrition_plan_pinned_nutrients', 'day_statuses', 'water_entries',
  'body_fat_readings', 'body_composition_readings', 'cycle_markers', 'body_photos',
  'sleep_sessions', 'sleep_segments', 'sleep_session_vitals', 'sleep_session_tags', 'sleep_checkins', 'sleep_checkin_tags', 'step_counts',
]);

/** Whether a row of the change log is health data: by its table, and for a measurement by what was measured. */
export const isHealthRow = (tbl: string, image: Record<string, unknown> | null | undefined): boolean =>
  HEALTH_DATA_TABLES.has(tbl) || (tbl === 'body_measurements' && !measurementKind(String(image?.kind_id)).essential);

/** Refuses a health-data write without the user's open consent (any version: a newer notice is asked for in the app, not by refusing). */
export async function requireHealthDataConsent(tx: BaseTx): Promise<void> {
  const [open] = await tx.select('consents', { purpose: 'health_data', withdrawn_at: null }, [], 1);
  if (!open)
    throw new CommandError(
      'forbidden',
      tx.actor.kind === 'agent'
        ? 'The user has not agreed to Swole keeping their food, body and sleep data, or has withdrawn it. They can agree on the Lifestyle tab in the app.'
        : 'Agree to the notice on the Lifestyle tab first.',
      { consent: 'health_data' },
    );
}
