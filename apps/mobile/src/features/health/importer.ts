/**
 * Imports from the phone's health store (lifestyle 2.8, ADR 0054), the same on every platform: for each
 * kind the user allowed, read what changed since its token (the first time, and after a token expires,
 * the last IMPORT.firstReadDays days), drop what Swole wrote itself, check every record with the rules
 * its manual entry follows (`importProblem`), and run `import_health_records` on the phone with the
 * ones that pass, a few at a time (a night alone; deletions at the source, and steps of days counted again, in calls of their own; a refused group
 * again one record at a time). Records that fail are listed under "Not imported"
 * with the reason, so one bad record never blocks the rest. A token moves on only after its records
 * are in. Every write is the shared command, so the change log, sync and agents see imports as they
 * see any change.
 */
import { CommandError, DAY_MS, IMPORT, addDays, importProblem, type ImportDeletion, type ImportKind, type ImportRecord } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { addNotImported, addRun, readLink, readStepsLedger, saveLink, saveStepsLedger, whenOf, type NotImported, type StepsLedger } from './link';
import type { HealthStore, ReadBatch } from './store';

export interface ImportSummary {
  inserted: number;
  updated: number;
  deleted: number;
  notImported: number;
}

/**
 * Only with both consents in force (DPDP, lifestyle 2.12) does anything come in: the health store's
 * and the health-data one (without it import_health_records refuses, so nothing is read for nothing).
 */
export function healthConsented(engine: Engine): boolean {
  const open = (purpose: string) => engine.read('consents', { purpose, withdrawn_at: null }, [], 1).length > 0;
  return open('health_connect') && open('health_data');
}

/** The kinds this run reads: what the user allowed, cycle markers only while they keep them (B-7). */
function kindsToRead(engine: Engine, read: readonly ImportKind[]): ImportKind[] {
  const cycleOn = !!engine.aggregate('lifestyle_settings', {})?.value.cycleMarkersEnabled;
  return read.filter((k) => k !== 'cycle' || cycleOn);
}

/** Records in command-sized groups: up to IMPORT.batchRecords, a night with its stages alone. */
export function batches(records: readonly ImportRecord[]): ImportRecord[][] {
  const out: ImportRecord[][] = [];
  let cur: ImportRecord[] = [];
  for (const r of records) {
    if (r.kind === 'sleep') {
      out.push([r]);
      continue;
    }
    cur.push(r);
    if (cur.length === IMPORT.batchRecords) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Steps carry no record id: for each day a store counted again in full, the apps whose count this phone
 * imported (`ledger`) and the recount no longer has (refused counts still count as there) are named
 * with the count this phone wrote, and the command removes those rows while they still hold it.
 * Another phone's counts are never named.
 */
export function recountDeletions(batch: ReadBatch, ledger: StepsLedger): ImportDeletion[] {
  if (!batch.recounted) return [];
  const out: ImportDeletion[] = [];
  for (let day = batch.recounted.from; day <= batch.recounted.to; day = addDays(day, 1)) {
    const here = new Set(batch.records.filter((r) => r.kind === 'steps' && r.day === day).map((r) => r.origin));
    const gone = Object.entries(ledger[day] ?? {})
      .filter(([origin]) => !here.has(origin))
      .map(([origin, steps]) => ({ origin, steps }));
    if (gone.length) out.push({ kind: 'steps', day, gone });
  }
  return out;
}

/** The oldest day the steps ledger keeps: the recount window (IMPORT.firstReadDays) and one day more, so a day in any time zone stays. */
const ledgerFrom = (now: Date) => addDays(now.toISOString().slice(0, 10), -(IMPORT.firstReadDays + 1));

/** The ledger after counts this phone imported and deletions it sent, without days older than the recount window. */
export function nextStepsLedger(ledger: StepsLedger, imported: readonly ImportRecord[], deleted: readonly ImportDeletion[], oldestDay: string): StepsLedger {
  const out: StepsLedger = {};
  for (const [day, apps] of Object.entries(ledger)) if (day >= oldestDay) out[day] = { ...apps };
  for (const r of imported) if (r.kind === 'steps' && r.day >= oldestDay) (out[r.day] ??= {})[r.origin] = r.steps;
  for (const d of deleted)
    if (d.kind === 'steps' && 'gone' in d && out[d.day]) {
      for (const g of d.gone) if (out[d.day]![g.origin] === g.steps) delete out[d.day]![g.origin];
      if (!Object.keys(out[d.day]!).length) delete out[d.day];
    }
  return out;
}

/** A run stopped between calls (the user signed out): the kind's token stays where it was. */
class ImportStopped extends Error {}

/** One kind's batch through the command, stopping before a call once `stopped()`. Returns its counts and what wasn't imported. */
async function importBatch(engine: Engine, store: HealthStore, kind: ImportKind, batch: ReadBatch, now: Date, stopped: () => boolean): Promise<ImportSummary & { rejected: NotImported[] }> {
  const sum = { inserted: 0, updated: 0, deleted: 0, notImported: 0 };
  const rejected: NotImported[] = [];
  const seenAt = now.toISOString();
  const good: ImportRecord[] = [];
  for (const r of batch.records) {
    if (r.origin === store.ownOrigin) continue;
    const problem = importProblem(r, seenAt);
    if (problem) console.log(`[health] ${kind} not imported: ${problem.replace(/[\d.]+/g, '#')}`);
    if (problem) rejected.push({ seenAt, kind, origin: r.origin, externalId: 'externalId' in r ? r.externalId : null, when: whenOf(r), reason: problem });
    else good.push(r);
  }
  const origins = (rs: readonly ImportRecord[]) => batch.origins.filter((o) => rs.some((r) => r.origin === o.packageName));
  const add = (o: { inserted?: number; updated?: number; deleted?: number }) => {
    sum.inserted += o.inserted ?? 0;
    sum.updated += o.updated ?? 0;
    sum.deleted += o.deleted ?? 0;
  };
  const send = (records: readonly ImportRecord[], deletions: readonly ImportDeletion[]) => {
    if (stopped()) throw new ImportStopped('stopped');
    return engine.run<{ inserted: number; updated: number; deleted: number }>('import_health_records', { platform: store.platform, origins: origins(records), records, deletions });
  };
  // Deletions at the source go in calls of their own, so a refused record never takes them with it. A
  // refused deletion call throws: the kind's token stays where it was and the next run reads them again.
  // A night rebuilt under another id: the row under its old id goes (only ids this phone holds a row for, so nothing is sent for the rest).
  const replaced = (batch.replaced ?? []).filter((id) => engine.read('sleep_sessions', { external_id: id }, [], 1).length > 0);
  const deletions = kind === 'steps' ? recountDeletions(batch, readStepsLedger(engine)) : [...batch.deletions, ...replaced].map((externalId) => ({ kind, externalId }) as ImportDeletion);
  // The step counts this phone wrote and removed, for its ledger (only what the command took).
  const imported: ImportRecord[] = [];
  const removed: ImportDeletion[] = [];
  const settleLedger = () => {
    if (kind === 'steps') saveStepsLedger(engine, nextStepsLedger(readStepsLedger(engine), imported, removed, ledgerFrom(now)));
  };
  try {
    for (let i = 0; i < deletions.length; i += IMPORT.batchRecords) {
      const part = deletions.slice(i, i + IMPORT.batchRecords);
      add((await send([], part)).output);
      removed.push(...part);
    }
    for (const group of batches(good)) {
      try {
        add((await send(group, [])).output);
        imported.push(...group);
      } catch (e) {
        // The phone's run of the command refused the group (a rule the pre-check doesn't know): each record
        // is tried alone, so only the ones refused are listed and the rest come in.
        if (!(e instanceof CommandError)) throw e;
        for (const rec of group) {
          let refusal: CommandError | null = group.length === 1 ? e : null;
          if (!refusal)
            try {
              add((await send([rec], [])).output);
              imported.push(rec);
            } catch (one) {
              if (!(one instanceof CommandError)) throw one;
              refusal = one;
            }
          if (refusal) rejected.push({ seenAt, kind, origin: rec.origin, externalId: 'externalId' in rec ? rec.externalId : null, when: whenOf(rec), reason: refusal.message });
        }
      }
    }
  } finally {
    settleLedger();
  }
  sum.notImported = rejected.length;
  return { ...sum, rejected };
}

/** The run going on per user (an engine is one signed-in user's), and the stops of everyone waiting on it. */
const running = new WeakMap<Engine, { run: Promise<ImportSummary | null>; stops: (() => boolean)[] }>();

/**
 * One import run (on every foreground and from the background task). Runs once at a time: a run asked
 * for while one is going shares it, and it stops (between kinds and calls) once any caller's
 * `stopped()` is true: the user signed out. Answers null when there is nothing to do (not linked, no
 * consent, the store unavailable).
 */
export function runImport(engine: Engine, store: HealthStore, o: { background?: boolean; stopped: () => boolean }): Promise<ImportSummary | null> {
  const going = running.get(engine);
  if (going) {
    going.stops.push(o.stopped);
    return going.run;
  }
  const stops = [o.stopped];
  const run = importNow(engine, store, !!o.background, () => stops.some((f) => f())).finally(() => running.delete(engine));
  running.set(engine, { run, stops });
  return run;
}

async function importNow(engine: Engine, store: HealthStore, background: boolean, stopped: () => boolean): Promise<ImportSummary | null> {
  const link = readLink(engine);
  if (!link || link.platform !== store.platform || !healthConsented(engine)) return null;
  if ((await store.availability()) !== 'available') return null;
  const grants = await store.granted();
  if (background && !grants.background) return null;
  const now = engine.now();
  const total: ImportSummary = { inserted: 0, updated: 0, deleted: 0, notImported: 0 };
  const rejected: NotImported[] = [];
  let error: string | null = null;
  const tokens = { ...link.tokens };
  for (const kind of kindsToRead(engine, grants.read)) {
    if (stopped()) break;
    try {
      let batch: ReadBatch;
      let token: string;
      const held = tokens[kind];
      const c = held ? await store.changes(kind, held) : null;
      if (c && !c.expired) {
        batch = c;
        token = c.token;
      } else {
        // First read, or a token too old to use: a fresh position first, then the window, so nothing between is missed.
        token = await store.startToken(kind);
        batch = await store.readRange(kind, new Date(now.getTime() - IMPORT.firstReadDays * DAY_MS), now);
      }
      const r = await importBatch(engine, store, kind, batch, now, stopped);
      total.inserted += r.inserted;
      total.updated += r.updated;
      total.deleted += r.deleted;
      total.notImported += r.notImported;
      rejected.push(...r.rejected);
      tokens[kind] = token;
    } catch (e) {
      // Stopped part-way (the user signed out): this kind is read again next time, the rest wait.
      if (e instanceof ImportStopped) break;
      // A store that fails for one kind leaves that kind's token where it was: the next run reads it again.
      console.warn(`[health] reading ${kind} failed:`, e);
      error = e instanceof Error ? e.message : String(e);
    }
  }
  addNotImported(engine, rejected);
  const current = readLink(engine);
  // The user may have unlinked while this ran: then nothing is saved back.
  if (current?.linkedAt === link.linkedAt) saveLink(engine, { ...current, tokens, lastRunAt: now.toISOString(), lastError: error });
  addRun(engine, { at: now.toISOString(), ...total, error, background });
  return total;
}

/**
 * Older history (lifestyle 2.8: "older history with READ_HEALTH_DATA_HISTORY only when the user
 * asks"): everything before the first read's window, once. Tokens stay as they are.
 */
export async function importHistory(engine: Engine, store: HealthStore): Promise<ImportSummary | null> {
  const link = readLink(engine);
  if (!link || !healthConsented(engine)) return null;
  const grants = await store.granted();
  if (!grants.history) return null;
  const to = new Date(Date.parse(link.linkedAt) - IMPORT.firstReadDays * DAY_MS);
  const total: ImportSummary = { inserted: 0, updated: 0, deleted: 0, notImported: 0 };
  const rejected: NotImported[] = [];
  const now = engine.now();
  for (const kind of kindsToRead(engine, grants.read)) {
    // Older days were never imported, so nothing of them is removed (and no recount from 1970 is listed).
    const r = await importBatch(engine, store, kind, { ...(await store.readRange(kind, new Date(0), to)), deletions: [], recounted: undefined }, now, () => false);
    total.inserted += r.inserted;
    total.updated += r.updated;
    total.notImported += r.notImported;
    rejected.push(...r.rejected);
  }
  addNotImported(engine, rejected);
  const current = readLink(engine);
  if (current) saveLink(engine, { ...current, historyReadAt: now.toISOString() });
  return total;
}
