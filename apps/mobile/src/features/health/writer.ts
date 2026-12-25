/**
 * Writing back to the phone's health store (lifestyle 2.8 "Writes"): per kind, off until the user turns
 * it on, food entries as nutrition, water as hydration, manual weigh-ins and manual sleep. Swole writes
 * what the account holds, not what this phone typed: an entry an agent logged or another phone made is
 * written too, and a row deleted anywhere is deleted from the store. Each record is upserted under our
 * row's id with a version that only grows (Health Connect's clientRecordId and clientRecordVersion), and a
 * phone-only ledger remembers what went, so a run writes only what changed. The window is the importer's
 * (IMPORT.firstReadDays): older rows stay as they were written.
 */
import { DAY_MS, IMPORT, type CommandOutput, type WriteKind } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { healthConsented } from './importer';
import { readLedger, readLink, saveLedger, type WriteLedger } from './link';
import type { HealthStore, WriteRecord } from './store';

/** The account's "entered by hand" source: agents' entries name it too, so imported rows never go back out. */
const manualSource = (engine: Engine) => String(engine.read('data_sources', { kind: 'manual' }, [], 1)[0]?.id ?? '');

const TABLE: Record<WriteKind, string> = { food: 'food_entries', water: 'water_entries', weight: 'body_measurements', sleep: 'sleep_sessions' };
/** The rows a record is made of besides its root (a quick add's values, a night's stages). */
const CHILDREN: Partial<Record<WriteKind, { table: string; fk: string }>> = { food: { table: 'food_entry_quick_values', fk: 'entry_id' }, sleep: { table: 'sleep_segments', fk: 'session_id' } };

/**
 * What a row holds, to tell whether it changed since it was written: its columns and its children's,
 * without the change numbers (a row the server acknowledges gets a new one and holds the same).
 */
function signature(engine: Engine, kind: WriteKind, row: Record<string, unknown>): string {
  const strip = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'seq' && k !== 'version'));
  const c = CHILDREN[kind];
  return JSON.stringify([strip(row), ...(c ? engine.read(c.table, { [c.fk]: String(row.id) } as never).map(strip) : [])]);
}

/** The rows of a kind Swole would write now (the window; manual ones for weight and sleep), with what each holds. */
function candidates(engine: Engine, kind: WriteKind, since: string): { id: string; day: string; sig: string }[] {
  const where: Record<string, unknown> = kind === 'sleep' ? { end_at: { gte: since } } : { at: { gte: since } };
  if (kind === 'weight') where.kind_id = 'weight';
  if (kind === 'weight' || kind === 'sleep') where.source_id = manualSource(engine);
  return engine.read(TABLE[kind], where as never).map((r) => ({ id: String(r.id), day: String(r.day), sig: signature(engine, kind, r) }));
}

/** The records to write for rows that changed, each with the write version it goes out as. */
async function recordsFor(engine: Engine, kind: WriteKind, rows: readonly { id: string; day: string }[], version: (id: string) => number): Promise<WriteRecord[]> {
  const ids = new Set(rows.map((r) => r.id));
  if (kind === 'food') {
    const out: WriteRecord[] = [];
    for (const day of new Set(rows.map((r) => r.day))) {
      const d = (await engine.query<CommandOutput<'get_day'>>('get_day', { day })).output;
      for (const e of d.entries) if (ids.has(e.id)) out.push({ kind: 'food', id: e.id, version: version(e.id), at: e.at, name: e.name, values: e.values });
    }
    return out;
  }
  if (kind === 'water') return rows.map((r) => engine.aggregate('water_entry', { id: r.id })?.value).flatMap((w) => (w ? [{ kind: 'water' as const, id: w.id, version: version(w.id), at: w.at, volumeM3: w.volumeM3 }] : []));
  if (kind === 'weight') return rows.map((r) => engine.aggregate('body_measurement', { id: r.id })?.value).flatMap((w) => (w ? [{ kind: 'weight' as const, id: w.id, version: version(w.id), at: w.at, massKg: w.value }] : []));
  return rows
    .map((r) => engine.aggregate('sleep_session', { id: r.id })?.value)
    .flatMap((s) => (s ? [{ kind: 'sleep' as const, id: s.id, version: version(s.id), startAt: s.startAt, endAt: s.endAt, segments: s.segments }] : []));
}

/**
 * One write-back run: for each kind turned on, upsert the rows that changed and remove the ones gone
 * from the account. Answers how many were written and removed. A kind turned off keeps what it wrote.
 * Each write's version is the time of the write in milliseconds, or one more than this phone's last one
 * for the row if that is higher: it only grows, so after the ledger is gone (app data cleared, a
 * reinstall) a new write still outranks what the store holds (Health Connect and Apple Health keep the
 * higher version). Nothing is written without both consents in force, as nothing is read (the notice:
 * after a withdrawal Swole "reads and writes nothing more").
 */
export async function runWriteBack(engine: Engine, store: HealthStore, stopped: () => boolean): Promise<{ written: number; removed: number }> {
  const link = readLink(engine);
  if (!link || link.platform !== store.platform || !link.writes.length || !healthConsented(engine)) return { written: 0, removed: 0 };
  const granted = new Set((await store.granted()).write);
  const ledger: WriteLedger = { ...readLedger(engine) };
  const sinceIso = new Date(engine.now().getTime() - IMPORT.firstReadDays * DAY_MS).toISOString();
  let written = 0;
  let removed = 0;
  for (const kind of link.writes) {
    // The user signed out: what is done stays in the ledger, the rest waits.
    if (stopped()) break;
    if (!granted.has(kind)) continue;
    const had = { ...(ledger[kind] ?? {}) };
    const rows = candidates(engine, kind, sinceIso);
    const changed = rows.filter((r) => had[r.id]?.sig !== r.sig);
    const at = engine.now().getTime();
    const records = await recordsFor(engine, kind, changed, (id) => Math.max(at, (had[id]?.v ?? 0) + 1));
    if (records.length) await store.write(kind, records);
    for (const r of records) had[r.id] = { sig: changed.find((c) => c.id === r.id)!.sig, v: r.version };
    written += records.length;
    // Gone from the account (deleted here, by an agent or on another phone): removed from the store.
    const present = new Set(rows.map((r) => r.id));
    const gone = Object.keys(had).filter((id) => !present.has(id) && engine.read(TABLE[kind], { id }, [], 1).length === 0);
    if (gone.length) await store.remove(kind, gone);
    for (const id of gone) delete had[id];
    removed += gone.length;
    // Rows older than the window stay written; the ledger forgets them.
    for (const id of Object.keys(had)) if (!present.has(id)) delete had[id];
    ledger[kind] = had;
  }
  saveLedger(engine, ledger);
  return { written, removed };
}
