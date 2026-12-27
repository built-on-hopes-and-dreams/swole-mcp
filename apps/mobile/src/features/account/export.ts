/**
 * The data export (build spec §11, X-7 / DPDP): every table of the user's own data as one CSV, in
 * registry rank order, with the columns `schema.gen.ts` lists, private tables included (it is their
 * own copy), plus the body photos and the workouts' photos and videos, zipped for the share sheet. Generic over the registry: a new table
 * is exported with no code here. It waits for nothing unsent: the mirror must hold everything, so it
 * syncs first and refuses while changes still wait. RN-free (the share sheet is in share.ts).
 */
import { FOOD_SOURCES, NUTRIENT_IDS, OWNED_TABLES, SCHEMA, type Order, type TableName, type WorkoutMedia } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { utf8 } from '../../lib/zip';
import { readNotImported, readRuns } from '../health/link';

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
Lifestyle: food_entries (with food_revisions for your own foods and recipes), water_entries,
day_statuses, nutrition_plans, saved_meals, daily_stacks, body_measurements
(weight, height and tape), body_fat_readings,
body_composition_readings, cycle_markers, body_photos, sleep_sessions with
their segments, vitals and tags, sleep_checkins, step_counts, consents and data_sources (where each
imported row came from). A row's day is the local date it belongs to.
catalogue-foods.csv lists every catalogue food your entries, recipes, saved meals and stacks use, at
the revision they use, with its values per basis amount and its source and licence.
this-phone holds what only the phone that made the export keeps about its health store link: the
records it did not import, with the reason, and its import runs.
body-photos holds your progress photos as JPEG files, opened with the photo key on the phone that
made the export (a photo sealed with a key that phone doesn't hold, or one that won't open, is left
out and counted).
workout-media holds the photos and videos of your workouts, named by their id in workout_media.csv.
`;

/**
 * Pushes what waits and pulls to the head, and sends the photos still on the upload queue; refuses
 * when the phone can't (offline, changes or photos still waiting). A photo on the queue has no row
 * yet, so it is waited for rather than exported apart from body_photos.csv: the export stays one
 * consistent copy of what the account holds.
 */
export async function readyForExport(engine: Engine, photos: { run(): Promise<unknown>; pending(): readonly { photoId: string }[] }, held: () => readonly string[]): Promise<void> {
  await engine.sync();
  const s = engine.status();
  if (s.lastError) throw new ExportNotReady(`Swole couldn't sync just now, so the export could miss something. ${s.lastError}`);
  if (s.pending > 0) throw new ExportNotReady(`${s.pending} ${s.pending === 1 ? 'change is' : 'changes are'} still waiting to sync. Try again once they have.`);
  await photos.run();
  // One whose delete is held for Undo isn't sent meanwhile, and isn't waited for.
  const skip = new Set(held());
  const waiting = photos.pending().filter((p) => !skip.has(p.photoId)).length;
  if (waiting > 0) throw new ExportNotReady(`${waiting} progress ${waiting === 1 ? 'photo is' : 'photos are'} still waiting to upload. Try again once they have.`);
  // Recording an uploaded photo is a change of its own: it goes up too.
  await engine.sync();
  if (engine.status().pending > 0) throw new ExportNotReady('Changes are still waiting to sync. Try again once they have.');
}

/** Where the export's files go, one at a time (a zip written to a file on the phone). */
export interface ExportTarget {
  add(name: string, data: Uint8Array): Promise<void>;
}

/**
 * Writes the export's files to `out`, one at a time, so only one table's CSV or one photo is held.
 * `photo` gives a body photo's JPEG, opened with the user's key (downloaded when the phone has no
 * copy), or null when it can't be had. `held`: photos whose delete is held for Undo, left out (row and
 * file) as the screens leave them out. `media`: the file of a workout's photo or video, the same way. Resolves with how many photos couldn't be included.
 */
export async function writeExport(engine: Engine, photo: (p: { id: string; keyId: string; storagePath: string }) => Promise<Uint8Array | null>, out: ExportTarget, held: readonly string[], media: (m: WorkoutMedia) => Promise<Uint8Array | null>): Promise<{ missingPhotos: number }> {
  const skip = new Set(held);
  const rows = (table: string, order: Order) => engine.read(table, {}, order).filter((r) => table !== 'body_photos' || !skip.has(String(r.id)));
  await out.add('README.txt', utf8(README));
  for (const t of OWNED_TABLES) await out.add(`${t.name}.csv`, utf8(tableCsv(t.name as TableName, rows(t.name, t.key.map((c) => [c, 'asc'] as const)))));
  await out.add('catalogue-foods.csv', utf8(catalogueFoodsCsv(engine)));
  await out.add('this-phone/health-store-not-imported.csv', utf8(rowsCsv(['seenAt', 'kind', 'origin', 'externalId', 'when', 'reason'], readNotImported(engine))));
  await out.add('this-phone/health-store-imports.csv', utf8(rowsCsv(['at', 'background', 'inserted', 'updated', 'deleted', 'notImported', 'error'], readRuns(engine))));
  let missingPhotos = 0;
  for (const p of rows('body_photos', [['at', 'asc'], ['id', 'asc']])) {
    const path = String(p.storage_path);
    // A photo that won't open (damaged, or tampered with) is counted, never the end of the export.
    const bytes = await photo({ id: String(p.id), keyId: String(p.key_id), storagePath: path }).catch(() => null);
    if (bytes) await out.add(`body-photos/${path.slice(path.indexOf('/') + 1)}`, bytes);
    else missingPhotos++;
  }
  for (const { value: m } of engine.aggregates('workout_media', {}, [['created_at', 'asc'], ['id', 'asc']])) {
    const bytes = await media(m).catch(() => null);
    if (bytes) await out.add(`workout-media/${m.id}.${m.kind === 'video' ? 'mp4' : 'jpg'}`, bytes);
    else missingPhotos++;
  }
  return { missingPhotos };
}

/** Rows of named fields as CSV, a header first. */
export function rowsCsv<R extends object>(cols: readonly (keyof R & string)[], rows: readonly R[]): string {
  return [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * The catalogue foods the user's own rows name (entries and recipe ingredients at their revision;
 * saved meal and stack items at the current one), each with its values per basis amount and its
 * source and licence, so an export reads without Swole (X-10: every food shows its source).
 */
export function catalogueFoodsCsv(engine: Engine): string {
  const cat = `food_id GLOB 'f-*'`;
  const used = engine.sql.getAllSync<{ food_id: string; revision: number | null }>(
    `SELECT food_id, food_revision AS revision FROM main.food_entries WHERE owner_id = ?1 AND ${cat}
     UNION SELECT ingredient_food_id, ingredient_revision FROM main.recipe_ingredients WHERE owner_id = ?1 AND ingredient_food_id GLOB 'f-*'
     UNION SELECT food_id, NULL FROM main.saved_meal_items WHERE owner_id = ?1 AND ${cat}
     UNION SELECT food_id, NULL FROM main.daily_stack_items WHERE owner_id = ?1 AND ${cat}`,
    engine.owner,
  );
  const nutrientCols = NUTRIENT_IDS.filter((id) => SCHEMA.food_revisions.columns.some((c) => c.name === id));
  const cols = ['food_id', 'revision', 'name', 'brand', 'basis_amount', 'basis_unit', 'source_id', 'source', 'licence', ...nutrientCols];
  const seen = new Set<string>();
  const rows: Record<string, unknown>[] = [];
  for (const u of used) {
    const r = engine.sql.getFirstSync<Record<string, unknown>>(
      `SELECT r.*, f.source_id AS source_id FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id
       WHERE f.id = ? AND r.revision = COALESCE(?, f.current_revision)`,
      u.food_id,
      u.revision,
    );
    if (!r || seen.has(`${r.food_id}:${r.revision}`)) continue;
    seen.add(`${r.food_id}:${r.revision}`);
    const src = FOOD_SOURCES.find((x) => x.id === r.source_id);
    rows.push({ ...r, source: src?.attribution ?? null, licence: src?.licence ?? null });
  }
  rows.sort((a, b) => String(a.food_id).localeCompare(String(b.food_id)) || Number(a.revision) - Number(b.revision));
  return [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
