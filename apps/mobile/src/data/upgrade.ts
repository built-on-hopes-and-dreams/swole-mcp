/**
 * An app update changes the phone's own file where it stands (ADR 0089), the way SQLite's own procedure does it
 * (https://sqlite.org/lang_altertable.html#otheralter): the tables this version has as the last one had them are not
 * touched, new ones are added, and only a table whose definition changed is written anew from its old rows. All of it
 * is one transaction (schema.ts prepareUserDb), so a phone that is full, or an app killed half-way, keeps the file
 * it had, whole; there is no way from here to an empty one.
 *
 * A table that was renamed or reshaped needs a step: it writes the rows of today's table, in today's columns, as
 * `_old_<table>`. A step goes when no phone can still update from the version it starts at.
 */
import { derivedUuid } from '@swole/shared';
import type { SqlDb } from './sqlite';

const PREFIX = '_old_';
const old = (t: string) => `"${PREFIX}${t}"`;
const quoted = (names: Iterable<string>) => [...names].map((c) => `"${c}"`).join(', ');
const hasTable = (sql: SqlDb, t: string) => sql.getFirstSync(`SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ?`, t) != null;
const count = (sql: SqlDb, t: string) => sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM main."${t}"`)!.n;
/** The columns of a table that a write may name (table_info leaves the generated ones out). */
const columns = (sql: SqlDb, t: string) => sql.getAllSync<{ name: string }>(`PRAGMA main.table_info("${t}")`).map((c) => c.name);

/** Weigh-ins, tape readings and the profile's height became `body_measurements` (build 11 → 12, ADR 0073), as the server's
 * migration did it. It gave the height an id of its own, so this one stands in for it only until the next sync. */
function oneTableOfMeasurements(sql: SqlDb): void {
  if (!hasTable(sql, 'weigh_ins')) return;
  const cols = 'owner_id, id, "at", utc_offset_min, kind_id, side, pose, value, method, source_id, external_id, note, seq, version';
  sql.execSync(`CREATE TABLE ${old('body_measurements')} AS
    SELECT owner_id, id, "at", utc_offset_min, 'weight' AS kind_id, 'none' AS side, 'none' AS pose, mass_kg AS value, method, source_id, external_id, note, seq, version FROM main.weigh_ins
    UNION ALL
    SELECT owner_id, id, "at", utc_offset_min, site_id, side, pose, length_m, 'manual', source_id, NULL, note, seq, version FROM main.circumference_readings`);
  for (const p of sql.getAllSync<{ owner_id: string }>(`SELECT owner_id FROM main.profiles WHERE stature_m IS NOT NULL`))
    sql.runSync(
      `INSERT INTO ${old('body_measurements')} (${cols})
       SELECT p.owner_id, ?, coalesce(p.onboarded_at, p.created_at),
              coalesce((SELECT w.utc_offset_min FROM main.weigh_ins w WHERE w.owner_id = p.owner_id ORDER BY w."at", w.id LIMIT 1), 0),
              'height', 'none', 'none', p.stature_m, 'manual', d.id, NULL, '', p.version, p.version
       FROM main.profiles p JOIN main.data_sources d ON d.owner_id = p.owner_id AND d.kind = 'manual' WHERE p.owner_id = ?`,
      derivedUuid(p.owner_id, 'height'),
      p.owner_id,
    );
  sql.execSync(`CREATE TABLE ${old('tracked_measurements')} AS SELECT owner_id, site_id AS kind_id, side, pose, "position", seq FROM main.tracked_sites`);
  sql.execSync(`DELETE FROM main.unit_preferences WHERE quantity_id = 'stature'`);
}

/** Oldest first; each does nothing on a phone already past it. */
const STEPS: readonly ((sql: SqlDb) => void)[] = [oneTableOfMeasurements];

interface Definition {
  type: 'table' | 'index' | 'trigger';
  name: string;
  sql: string;
}
const defined = (sql: string): Definition | null => {
  const m = /^CREATE (?:UNIQUE )?(TABLE|INDEX|TRIGGER) (\w+)/.exec(sql);
  return m && { type: m[1]!.toLowerCase() as Definition['type'], name: m[2]!, sql };
};

/**
 * Makes the file's tables, indexes and triggers those of `ddl`; a statement that isn't a definition fills the table
 * made just before it, and runs only when that table is new. What the engine keeps for itself (`_*`) is left alone.
 * Foreign keys are off, and it runs inside the caller's transaction. Returns whether rows took a new shape: when none
 * did, everything the engine noted about them (unsent changes laid over them, undo) still fits.
 */
export function changeLayout(sql: SqlDb, ddl: readonly string[]): { reshaped: boolean } {
  const wanted = new Map(ddl.flatMap((s) => defined(s) ?? []).map((d) => [d.name, d]));
  for (const step of STEPS) step(sql);

  const there = sql.getAllSync<Definition & { tbl_name: string }>(
    `SELECT type, name, tbl_name, sql FROM main.sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_*'`,
  );
  const same = (o: Definition) => wanted.get(o.name)?.sql === o.sql;
  const tables = there.filter((o) => o.type === 'table' && !same(o)).map((o) => o.name);
  // An index or trigger that changed goes, and so does one of a table that is written anew: the new one's has the same name.
  for (const o of there) if (o.type !== 'table' && (!same(o) || tables.includes(o.tbl_name))) sql.execSync(`DROP ${o.type} main."${o.name}"`);
  // Without rewriting every table that names them (https://sqlite.org/pragma.html#pragma_legacy_alter_table).
  sql.execSync('PRAGMA legacy_alter_table = ON');
  try {
    // One that a step has written the rows of already is done with.
    for (const t of tables) sql.execSync(hasTable(sql, `${PREFIX}${t}`) ? `DROP TABLE main."${t}"` : `ALTER TABLE main."${t}" RENAME TO ${old(t)}`);
  } finally {
    sql.execSync('PRAGMA legacy_alter_table = OFF');
  }

  const have = new Set(sql.getAllSync<{ name: string }>(`SELECT name FROM main.sqlite_master WHERE sql IS NOT NULL`).map((r) => r.name));
  let made = false;
  for (const s of ddl) {
    const d = defined(s);
    if (d) made = !have.has(d.name);
    if (made) sql.execSync(s);
  }

  const aside = sql.getAllSync<{ name: string }>(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name GLOB '${PREFIX}*'`).map((r) => r.name);
  for (const from of aside) {
    const t = from.slice(PREFIX.length);
    if (wanted.has(t)) {
      const now = new Set(columns(sql, t));
      const cols = quoted(columns(sql, from).filter((c) => now.has(c)));
      // A row today's checks refuse can't be held; the server has it.
      sql.execSync(`INSERT OR IGNORE INTO main."${t}" (${cols}) SELECT ${cols} FROM main."${from}"`);
      const left = count(sql, from) - count(sql, t);
      if (left > 0) console.warn(`[sync] ${left} rows of ${t} don't fit this version and were left out`);
    }
    sql.execSync(`DROP TABLE main."${from}"`);
  }
  const reshaped = aside.length > 0;
  // Nor can a row whose parent was left out.
  while (reshaped) {
    const bad = sql.getAllSync<{ table: string; rowid: number }>('PRAGMA main.foreign_key_check');
    if (!bad.length) break;
    for (const r of bad) sql.runSync(`DELETE FROM main."${r.table}" WHERE rowid = ?`, r.rowid);
  }
  return { reshaped };
}
