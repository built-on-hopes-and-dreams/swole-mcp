/**
 * Imports from the phone's health store (lifestyle 2.8, ADR 0054), the same on every platform: for each
 * kind the user allowed, read what changed since its token (the first time, and after a token expires,
 * the last IMPORT.firstReadDays days), drop what Swole wrote itself, check every record with the rules
 * its manual entry follows (`importProblem`), and run `import_health_records` on the phone with the
 * ones that pass, a few at a time (a night alone). Records that fail are listed under "Not imported"
 * with the reason, so one bad record never blocks the rest. A token moves on only after its records
 * are in. Every write is the shared command, so the change log, sync and agents see imports as they
 * see any change.
 */
import { CommandError, DAY_MS, IMPORT, importProblem, type ImportKind, type ImportRecord } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { addNotImported, addRun, readLink, saveLink, whenOf, type NotImported } from './link';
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

/** One kind's batch through the command. Returns its counts and what wasn't imported. */
async function importBatch(engine: Engine, store: HealthStore, kind: ImportKind, batch: ReadBatch, now: Date): Promise<ImportSummary & { rejected: NotImported[] }> {
  const sum = { inserted: 0, updated: 0, deleted: 0, notImported: 0 };
  const rejected: NotImported[] = [];
  const seenAt = now.toISOString();
  const good: ImportRecord[] = [];
  for (const r of batch.records) {
    if (r.origin === store.ownOrigin) continue;
    const problem = importProblem(r, seenAt);
    if (problem) rejected.push({ seenAt, kind, origin: r.origin, externalId: 'externalId' in r ? r.externalId : null, when: whenOf(r), reason: problem });
    else good.push(r);
  }
  const origins = (rs: readonly ImportRecord[]) => batch.origins.filter((o) => rs.some((r) => r.origin === o.packageName));
  const deletions = kind === 'steps' ? [] : batch.deletions.map((externalId) => ({ kind, externalId }));
  const groups = batches(good);
  for (let i = 0; i < Math.max(groups.length, deletions.length ? 1 : 0); i++) {
    const records = groups[i] ?? [];
    try {
      const r = await engine.run<{ inserted: number; updated: number; deleted: number }>('import_health_records', {
        platform: store.platform,
        origins: origins(records),
        records,
        // Deletions go with the first group (a kind's deletions are few; more than a group's worth go in groups of their own below).
        deletions: i === 0 ? deletions.slice(0, IMPORT.batchRecords) : [],
      });
      sum.inserted += r.output.inserted;
      sum.updated += r.output.updated;
      sum.deleted += r.output.deleted;
    } catch (e) {
      // The phone's run of the command refused it (a rule the pre-check doesn't know): those records are listed, the rest go on.
      if (!(e instanceof CommandError)) throw e;
      for (const rec of records) rejected.push({ seenAt, kind, origin: rec.origin, externalId: 'externalId' in rec ? rec.externalId : null, when: whenOf(rec), reason: e.message });
    }
  }
  for (let i = IMPORT.batchRecords; i < deletions.length; i += IMPORT.batchRecords) {
    const r = await engine.run<{ deleted: number }>('import_health_records', { platform: store.platform, origins: [], records: [], deletions: deletions.slice(i, i + IMPORT.batchRecords) });
    sum.deleted += r.output.deleted;
  }
  sum.notImported = rejected.length;
  return { ...sum, rejected };
}

/** The run going on per user (an engine is one signed-in user's). */
const running = new WeakMap<Engine, Promise<ImportSummary | null>>();

/**
 * One import run (on every foreground and from the background task). Runs once at a time: a run asked
 * for while one is going shares it. Answers null when there is nothing to do (not linked, no consent,
 * the store unavailable).
 */
export function runImport(engine: Engine, store: HealthStore, o: { background?: boolean } = {}): Promise<ImportSummary | null> {
  const going = running.get(engine);
  if (going) return going;
  const run = importNow(engine, store, !!o.background).finally(() => running.delete(engine));
  running.set(engine, run);
  return run;
}

async function importNow(engine: Engine, store: HealthStore, background: boolean): Promise<ImportSummary | null> {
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
      const r = await importBatch(engine, store, kind, batch, now);
      total.inserted += r.inserted;
      total.updated += r.updated;
      total.deleted += r.deleted;
      total.notImported += r.notImported;
      rejected.push(...r.rejected);
      tokens[kind] = token;
    } catch (e) {
      // A store that fails for one kind leaves that kind's token where it was: the next run reads it again.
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
    const r = await importBatch(engine, store, kind, { ...(await store.readRange(kind, new Date(0), to)), deletions: [] }, now);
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
