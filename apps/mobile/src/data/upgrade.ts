/**
 * An app update changes the phone's own file where it stands (ADR 0089). The definitions in the file are compared with
 * today's: a table that is the same is not touched, a new one is added, and only one whose definition changed is
 * written anew from its old rows. All of it is one transaction (schema.ts prepareUserDb), so a phone that is full, or
 * an app killed half-way, keeps the file it had, whole. So does one with a row that has no place in this version:
 * no row is ever left out to make the rest fit.
 *
 * A table that was renamed or reshaped needs a step: it writes the rows of today's table, in today's columns, as
 * `_old_<table>`, and drops the tables it read. A step goes when no phone can still update from the version it starts at.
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
  for (const p of sql.getAllSync<{ owner_id: string }>(`SELECT owner_id FROM main.profiles WHERE stature_m IS NOT NULL`)) {
    const { changes } = sql.runSync(
      `INSERT INTO ${old('body_measurements')} (${cols})
       SELECT p.owner_id, ?, coalesce(p.onboarded_at, p.created_at),
              coalesce((SELECT w.utc_offset_min FROM main.weigh_ins w WHERE w.owner_id = p.owner_id ORDER BY w."at", w.id LIMIT 1), 0),
              'height', 'none', 'none', p.stature_m, 'manual', d.id, NULL, '', p.version, p.version
       FROM main.profiles p JOIN main.data_sources d ON d.owner_id = p.owner_id AND d.kind = 'manual' WHERE p.owner_id = ?`,
      derivedUuid(p.owner_id, 'height'),
      p.owner_id,
    );
    if (changes !== 1) throw new Error('A height has no source to go with');
  }
  sql.execSync(`CREATE TABLE ${old('tracked_measurements')} AS SELECT owner_id, site_id AS kind_id, side, pose, "position", seq FROM main.tracked_sites`);
  sql.execSync(`DELETE FROM main.unit_preferences WHERE quantity_id = 'stature'`);
  for (const t of ['weigh_ins', 'circumference_readings', 'tracked_sites']) sql.execSync(`DROP TABLE main.${t}`);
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
  const orphans = () => sql.getAllSync<{ table: string; parent: string }>('PRAGMA main.foreign_key_check');
  const before = orphans().length;
  for (const step of STEPS) step(sql);

  const there = sql.getAllSync<Definition & { tbl_name: string }>(
    `SELECT type, name, tbl_name, sql FROM main.sqlite_master WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_*'`,
  );
  const same = (o: Definition) => wanted.get(o.name)?.sql === o.sql;
  const tables = there.filter((o) => o.type === 'table' && !same(o)).map((o) => o.name);
  // An index or trigger that changed goes, and so does one of a table that is written anew: the new one's has the same name.
  for (const o of there) if (o.type !== 'table' && (!same(o) || tables.includes(o.tbl_name))) sql.execSync(`DROP ${o.type} main."${o.name}"`);
  // Set aside under another name, which is safe only like this: foreign keys off, its triggers gone, and
  // without rewriting every table that names it (https://sqlite.org/pragma.html#pragma_legacy_alter_table).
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
      // A row today's checks refuse fails here.
      sql.execSync(`INSERT INTO main."${t}" (${cols}) SELECT ${cols} FROM main."${from}"`);
    } else if (count(sql, from)) throw new Error(`This version has no place for what is in ${t}`);
    sql.execSync(`DROP TABLE main."${from}"`);
  }
  const reshaped = aside.length > 0;
  if (reshaped) {
    const now = orphans();
    const bad = now.at(-1);
    if (bad && now.length > before) throw new Error(`A row of ${bad.table} would be left without its ${bad.parent}`);
  }
  return { reshaped };
}
