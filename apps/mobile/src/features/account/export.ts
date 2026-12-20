/**
 * The data export (build spec §11, X-7 / DPDP): every table of the user's own data as one CSV, in
 * registry rank order, with the columns `schema.gen.ts` lists, private tables included (it is their
 * own copy), plus the body photos, zipped for the share sheet. Generic over the registry: a new table
 * is exported with no code here. It waits for nothing unsent: the mirror must hold everything, so it
 * syncs first and refuses while changes still wait. RN-free (the share sheet is in share.ts).
 */
import { OWNED_TABLES, SCHEMA, type TableName } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { utf8 } from '../../lib/zip';

/** Why an export can't be made now, in the phone's words. */
export class ExportNotReady extends Error {}

/** One CSV cell (RFC 4180): empty for no value, quoted when it holds a comma, quote or line break. */
export function csvCell(v: unknown): string {
  if (v == null) return '';
  const s = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A table's rows as CSV: a header of its columns, then one line per row. */
export function tableCsv(table: TableName, rows: readonly Record<string, unknown>[]): string {
  const cols = SCHEMA[table].columns.map((c) => c.name);
  return [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const README = `Your Swole data

One CSV file per table, as Swole stores it. Every value is in SI units: mass in kg, length and
distance in m, time and rest in s, energy in J; nutrients carry their unit in the column name
(protein_g, iron_mg). Times are UTC with the local offset in its own column (utc_offset_min).
Ids link the tables: a workout_sets row names its workout_id and workout_exercise_id.
Exercises and foods named by an id starting cat- or f- are from Swole's catalogue.
body-photos holds your progress photos as JPEG files, opened with the photo key on the phone that
made the export (a photo sealed with a key that phone doesn't hold is left out and counted).
`;

/** Pushes what waits and pulls to the head; refuses when the phone can't (offline, or changes still waiting). */
export async function readyForExport(engine: Engine): Promise<void> {
  await engine.sync();
  const s = engine.status();
  if (s.lastError) throw new ExportNotReady(`Swole couldn't sync just now, so the export could miss something. ${s.lastError}`);
  if (s.pending > 0) throw new ExportNotReady(`${s.pending} ${s.pending === 1 ? 'change is' : 'changes are'} still waiting to sync. Try again once they have.`);
}

/** Where the export's files go, one at a time (a zip written to a file on the phone). */
export interface ExportTarget {
  add(name: string, data: Uint8Array): Promise<void>;
}

/**
 * Writes the export's files to `out`, one at a time, so only one table's CSV or one photo is held.
 * `photo` gives a body photo's JPEG, opened with the user's key (downloaded when the phone has no
 * copy), or null when it can't be had. Resolves with how many photos couldn't be included.
 */
export async function writeExport(engine: Engine, photo: (p: { id: string; keyId: string; storagePath: string }) => Promise<Uint8Array | null>, out: ExportTarget): Promise<{ missingPhotos: number }> {
  await out.add('README.txt', utf8(README));
  for (const t of OWNED_TABLES) await out.add(`${t.name}.csv`, utf8(tableCsv(t.name as TableName, engine.read(t.name, {}, t.key.map((c) => [c, 'asc'] as const)))));
  let missingPhotos = 0;
  for (const p of engine.read('body_photos', {}, [['at', 'asc'], ['id', 'asc']])) {
    const path = String(p.storage_path);
    const bytes = await photo({ id: String(p.id), keyId: String(p.key_id), storagePath: path });
    if (bytes) await out.add(`body-photos/${path.slice(path.indexOf('/') + 1)}`, bytes);
    else missingPhotos++;
  }
  return { missingPhotos };
}
