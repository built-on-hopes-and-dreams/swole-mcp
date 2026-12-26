/**
 * The user's rows across an update that changes the mirror's tables (ADR 0079): the phone moves them itself,
 * so the new version opens on them at once, with no connection. What it moves stands in until the next sync,
 * which takes the server's rows in one swap (engine.ts snapshot).
 *
 * Every table of the old mirror is set aside as `_old_<name>`. A step then turns tables that were renamed or
 * reshaped into today's; the rest go over as they are, by the columns both have. A step goes when no phone
 * can still update from the version it starts at.
 */
import { derivedUuid } from '@swole/shared';
import { MIRROR_TABLES } from './mirror.gen';
import { storableColumns } from './rows';
import type { SqlDb } from './sqlite';

const PREFIX = '_old_';
const old = (t: string) => `"${PREFIX}${t}"`;
const tablesLike = (sql: SqlDb, glob: string) => sql.getAllSync<{ name: string }>(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name GLOB ?`, glob).map((r) => r.name);
const has = (sql: SqlDb, t: string) => tablesLike(sql, `${PREFIX}${t}`).length > 0;
const columns = (sql: SqlDb, t: string) => new Set(sql.getAllSync<{ name: string }>(`SELECT name FROM pragma_table_info(?)`, `${PREFIX}${t}`).map((c) => c.name));

/** Weigh-ins, tape readings and the profile's height became `body_measurements` (build 11 → 12, ADR 0073), as the server's
 * migration did it. It gave the height an id of its own, so this one stands in for it only until the next sync. */
function oneTableOfMeasurements(sql: SqlDb): void {
  if (!has(sql, 'weigh_ins')) return;
  const cols = 'owner_id, id, "at", utc_offset_min, kind_id, side, pose, value, method, source_id, external_id, note, seq, version';
  sql.execSync(`CREATE TABLE ${old('body_measurements')} AS
    SELECT owner_id, id, "at", utc_offset_min, 'weight' AS kind_id, 'none' AS side, 'none' AS pose, mass_kg AS value, method, source_id, external_id, note, seq, version FROM ${old('weigh_ins')}
    UNION ALL
    SELECT owner_id, id, "at", utc_offset_min, site_id, side, pose, length_m, 'manual', source_id, NULL, note, seq, version FROM ${old('circumference_readings')}`);
  for (const p of sql.getAllSync<{ owner_id: string }>(`SELECT owner_id FROM ${old('profiles')} WHERE stature_m IS NOT NULL`))
    sql.runSync(
      `INSERT INTO ${old('body_measurements')} (${cols})
       SELECT p.owner_id, ?, coalesce(p.onboarded_at, p.created_at),
              coalesce((SELECT w.utc_offset_min FROM ${old('weigh_ins')} w WHERE w.owner_id = p.owner_id ORDER BY w."at", w.id LIMIT 1), 0),
              'height', 'none', 'none', p.stature_m, 'manual', d.id, NULL, '', p.version, p.version
       FROM ${old('profiles')} p JOIN ${old('data_sources')} d ON d.owner_id = p.owner_id AND d.kind = 'manual' WHERE p.owner_id = ?`,
      derivedUuid(p.owner_id, 'height'),
      p.owner_id,
    );
  sql.execSync(`CREATE TABLE ${old('tracked_measurements')} AS SELECT owner_id, site_id AS kind_id, side, pose, "position", seq FROM ${old('tracked_sites')}`);
  sql.execSync(`DELETE FROM ${old('unit_preferences')} WHERE quantity_id = 'stature'`);
}

/** Oldest first; each does nothing on a phone already past it. */
const STEPS: readonly ((sql: SqlDb) => void)[] = [oneTableOfMeasurements];

/** Renames the old mirror's tables aside, so they take no more room. `tables`: the mirror's own tables in the file. */
export function setAside(sql: SqlDb, tables: readonly string[]): void {
  // Their indexes and triggers go: the new tables' have the same names.
  for (const o of sql.getAllSync<{ type: string; name: string }>(`SELECT type, name FROM main.sqlite_master WHERE type IN ('trigger', 'index') AND sql IS NOT NULL AND tbl_name IN (SELECT value FROM json_each(?))`, JSON.stringify(tables)))
    sql.execSync(`DROP ${o.type} main."${o.name}"`);
  // Without rewriting every table that names them (https://sqlite.org/pragma.html#pragma_legacy_alter_table).
  sql.execSync('PRAGMA legacy_alter_table = ON');
  try {
    for (const t of tables) sql.execSync(`ALTER TABLE main."${t}" RENAME TO ${old(t)}`);
  } finally {
    sql.execSync('PRAGMA legacy_alter_table = OFF');
  }
}

/** Moves what was set aside into the new, empty mirror. Foreign keys are off (schema.ts prepareUserDb). */
export function carryOver(sql: SqlDb): void {
  for (const step of STEPS) step(sql);
  for (const t of MIRROR_TABLES) {
    if (!has(sql, t)) continue;
    const there = columns(sql, t);
    const cols = storableColumns(t).filter((c) => there.has(c)).map((c) => `"${c}"`).join(', ');
    // A row today's checks refuse is left out: it can't be shown, and the server has it.
    sql.execSync(`INSERT OR IGNORE INTO "${t}" (${cols}) SELECT ${cols} FROM ${old(t)}`);
  }
  for (const t of tablesLike(sql, `${PREFIX}*`)) sql.execSync(`DROP TABLE "${t}"`);
  // Nor can one whose parent was left out.
  for (;;) {
    const bad = sql.getAllSync<{ table: string; rowid: number }>('PRAGMA main.foreign_key_check');
    if (!bad.length) break;
    for (const r of bad) sql.runSync(`DELETE FROM "${r.table}" WHERE rowid = ?`, r.rowid);
  }
}
