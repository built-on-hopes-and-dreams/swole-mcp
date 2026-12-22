/**
 * The device-wide catalogue `catalog.db` (ADR 0051, build spec §5.9), attached to each user's
 * database as `cat`. It holds catalogue-account rows only: the exercise catalogue (and foods once
 * phase 2 releases them), each domain at a release number. On first launch it is filled from the
 * release bundled with the app; afterwards `GET /v1/catalog/:domain?since=<rev>` deltas replace each
 * changed item whole (the parent row and all of its children). Features read it and never write it;
 * the engine applies releases. `cat.exercise_search` (FTS5) follows every release.
 *
 * Foods come from the food pack (ADR 0053): a read-only SQLite file in the app holding the food tables
 * of this layout, filled, at a release. A fresh catalogue copies them in (one INSERT … SELECT per
 * table), so 26,000 foods are not parsed from JSON; later releases arrive as deltas like exercises.
 * `cat.food_search` (words) and `cat.food_trigram` (letter trigrams, for spellings) follow every release.
 */
import {
  CATALOG_TABLES,
  CATALOGUE_ACCOUNT,
  exerciseAggregate,
  type CatalogDomain,
  type Exercise,
  type Rec,
} from '@swole/shared';
import { CATALOG_DDL, CATALOG_DB_TABLES, CATALOG_SCHEMA_HASH } from './mirror.gen';
import { keyColumns, toStored, upsertStored } from './rows';
import { finallyBoth, finallyBothAsync, undoOnFailure, undoOnFailureAsync } from './cleanup';
import type { AsyncSqlDb, SqlDb, SqlValue } from './sqlite';

/** A catalogue release as the API sends it (exerciseReleaseSchema, generic over domains). */
export interface CatalogRelease {
  domain: CatalogDomain;
  rev: number;
  since: number;
  tables: Record<string, readonly Rec[]>;
}

const CAT_META = `CREATE TABLE IF NOT EXISTS cat._meta (key TEXT PRIMARY KEY, value TEXT)`;
const SEARCH = `CREATE VIRTUAL TABLE cat.exercise_search USING fts5(exercise_id UNINDEXED, name, aliases)`;
const FOOD_SEARCH = `CREATE VIRTUAL TABLE cat.food_search USING fts5(food_id UNINDEXED, name, aliases, tokenize = 'unicode61 remove_diacritics 2')`;
const FOOD_TRIGRAM = `CREATE VIRTUAL TABLE cat.food_trigram USING fts5(food_id UNINDEXED, text, tokenize = 'trigram')`;
const SEARCH_TABLES = ['exercise_search', 'food_search', 'food_trigram'];

const catMeta = (sql: SqlDb, key: string) => sql.getFirstSync<{ value: string | null }>('SELECT value FROM cat._meta WHERE key = ?', key)?.value ?? null;
const setCatMeta = (sql: SqlDb, key: string, value: string) =>
  sql.runSync('INSERT INTO cat._meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);

/** Each connection's catalogue releases, read once and kept by every release applied (screens ask on every render). */
const revs = new WeakMap<SqlDb, Map<CatalogDomain, number>>();

/** The release of a domain this device holds (0: none). */
export function catalogRev(sql: SqlDb, domain: CatalogDomain): number {
  let held = revs.get(sql);
  if (!held) revs.set(sql, (held = new Map()));
  let rev = held.get(domain);
  if (rev === undefined) held.set(domain, (rev = Number(catMeta(sql, `rev:${domain}`) ?? 0)));
  return rev;
}

/** Forgets what was kept (a transaction that applied a release rolled back): the next read asks the file. */
export const forgetCatalogRevs = (sql: SqlDb): void => void revs.delete(sql);

function setCatalogRev(sql: SqlDb, domain: CatalogDomain, rev: number): void {
  setCatMeta(sql, `rev:${domain}`, String(rev));
  revs.get(sql)?.set(domain, rev);
}

/** This device's id (registered with each sync client; survives switching accounts). */
export function deviceId(sql: SqlDb, uuid: () => string): string {
  const id = catMeta(sql, 'device_id');
  if (id) return id;
  const made = uuid();
  setCatMeta(sql, 'device_id', made);
  return made;
}

// ── preparing the catalogue ────────────────────────────────────────────────────────────────────
//
// A fresh catalogue (first launch, or a new layout) is made from what the app bundles: the exercise
// release (JSON) and the food pack (a SQLite file). That is some 24,000 rows and three search indexes,
// seconds of work on a phone, so it is done once per bundle, on its own connection with the async API
// before anyone signs in (data/deviceCatalog.ts), never while a screen waits on the JS thread.
//
// The work is one list of steps, each one transaction that records itself done in `cat._meta`
// (`prepare:<plan>` = steps done, where the plan names the layout, the steps and the release of every
// bundled source), so a launch killed halfway goes on from the step it was on, and an app update that
// bundles something else starts again from the first. The catalogue counts as ready only once its
// last step wrote `schema_hash`. A domain's tables refer to each other (a food to its current
// revision), so the steps write with foreign keys off and the last step checks every reference at
// once. Steps yield their statements; an executor runs them on a synchronous connection (Node: tests,
// scripts) or an async one (the phone): the same steps either way. A step also yields `SLICE` after
// each piece of JS work (an exercise made into rows, a hundred rows encoded): the async executor gives
// the JS thread back there once SLICE_MS has gone since it last did.

/** A pack file bundled with the app (scripts/foods/build.ts writes it): its tables are catalogue tables of one domain. */
export interface CatalogPack {
  path: string;
  domain: CatalogDomain;
}

/** A pack with what its `pack_meta` says it holds (read before the plan is made). */
interface ReadPack extends CatalogPack {
  rev: number;
  hash: string;
}

/**
 * A release bundled with the app, item by item (an item: one aggregate's rows by table), so its rows
 * are made only as the step writing them reaches them, a slice at a time.
 */
export interface BundledRelease {
  domain: CatalogDomain;
  rev: number;
  items(): Iterable<Readonly<Record<string, readonly Rec[]>>>;
}

/** A whole release as one item (tests, and releases made as rows already). */
export const bundledRelease = (r: CatalogRelease): BundledRelease => ({ domain: r.domain, rev: r.rev, items: () => [r.tables] });

/** One statement of a step: a write, or a read whose rows go back to the step. */
export interface CatalogStatement {
  sql: string;
  params?: readonly SqlValue[];
  read?: true;
}

/** Yielded by a step after a piece of JS work: a place the async executor may give the JS thread back. */
export const SLICE = Symbol('slice');
/** The longest the async executor holds the JS thread between turns while it makes rows (a 60 Hz frame is 16.7 ms). */
export const SLICE_MS = 8;

type StepYield = CatalogStatement | typeof SLICE;

export interface CatalogStep {
  name: string;
  /** Files the step reads, attached before its transaction and detached after (SQLite attaches only outside one). */
  attach?: readonly { alias: string; path: string }[];
  statements: () => Generator<StepYield, void, Rec[]>;
}

/** Rows per statement when bundled rows are written: one JSON array each, so a step is a few statements, not thousands. */
const ROWS_PER_STATEMENT = 1000;
/** Rows encoded between two SLICE yields. */
const ROWS_PER_SLICE = 100;

/**
 * What is left to make the catalogue this build's: null when it is (its `schema_hash` is this
 * build's), else the steps and how many of them a run cut short already did (one that made the same
 * plan: this layout, these steps, these releases). `meta` is `cat._meta`; `packs` as read
 * (readPackSync, readPackAsync).
 */
export function catalogWork(meta: ReadonlyMap<string, string>, bundled: () => readonly BundledRelease[], packs: readonly ReadPack[]): { steps: CatalogStep[]; done: number } | null {
  if (meta.get('schema_hash') === CATALOG_SCHEMA_HASH) return null;
  const releases = bundled();
  const steps: CatalogStep[] = [resetStep()];
  for (const r of releases) steps.push(...releaseSteps(r));
  packs.forEach((p, i) => steps.push(...packSteps(p, `pack${i}`)));
  steps.push({
    name: 'ready',
    *statements() {
      // Steps commit apart, so references are checked here, once, over the whole catalogue (the executors write with foreign keys off).
      const broken = yield { sql: 'PRAGMA cat.foreign_key_check', read: true };
      if (broken.length) throw new Error(`The catalogue's rows refer to rows it lacks: ${JSON.stringify(broken.slice(0, 5))}`);
      yield { sql: `DELETE FROM cat._meta WHERE key LIKE 'prepare:%'` };
      yield setMetaStatement('schema_hash', CATALOG_SCHEMA_HASH);
    },
  });
  const prepared = `prepare:${planHash({
    layout: CATALOG_SCHEMA_HASH,
    steps: steps.map((s) => s.name),
    releases: releases.map((r) => [r.domain, r.rev]),
    packs: packs.map((p) => [p.domain, p.rev, p.hash]),
  })}`;
  // Every step but the last records itself done in its own transaction; the first drops the records of other plans; the last clears them.
  const marked = steps.map((s, i) => (i === steps.length - 1 ? s : markedDone(s, prepared, i + 1)));
  const done = Number(meta.get(prepared) ?? 0);
  return { steps: marked, done: Number.isInteger(done) && done > 0 && done < steps.length ? done : 0 };
}

/** A plan's name in `_meta`: cyrb53 (a 53-bit string hash) of its JSON, in hex. Not a secret, only an identity. */
function planHash(plan: unknown): string {
  const text = JSON.stringify(plan);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

/** The step with its last statement recording it done (`done` steps of the plan are). */
function markedDone(step: CatalogStep, prepared: string, done: number): CatalogStep {
  return {
    ...step,
    *statements() {
      if (done === 1) yield { sql: `DELETE FROM cat._meta WHERE key LIKE 'prepare:%' AND key <> ?`, params: [prepared] };
      yield* step.statements();
      yield setMetaStatement(prepared, String(done));
    },
  };
}
export const READ_CAT_META: CatalogStatement = { sql: 'SELECT key, value FROM cat._meta', read: true };

const setMetaStatement = (key: string, value: string): CatalogStatement => ({
  sql: 'INSERT INTO cat._meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  params: [key, value],
});

/** Drops whatever layout was there and makes this build's, empty (the device id in `_meta` stays). */
function resetStep(): CatalogStep {
  return {
    name: 'layout',
    *statements() {
      for (const t of [...SEARCH_TABLES, ...[...CATALOG_DB_TABLES].reverse()]) yield { sql: `DROP TABLE IF EXISTS cat."${t}"` };
      yield { sql: `DELETE FROM cat._meta WHERE key = 'schema_hash' OR key LIKE 'rev:%'` };
      for (const s of CATALOG_DDL) yield { sql: s };
      for (const s of [SEARCH, FOOD_SEARCH, FOOD_TRIGRAM]) yield { sql: s };
    },
  };
}

/** A bundled release: its rows, item by item (what applyRelease writes, in a few statements), then its search index and its release number. */
function releaseSteps(r: BundledRelease): CatalogStep[] {
  return [
    { name: `${r.domain}:rows`, statements: () => releaseRows(r) },
    {
      name: `${r.domain}:search`,
      *statements() {
        if (r.domain === 'exercises') yield* indexExercisesStatements();
        else yield* indexFoodsStatements();
        yield setMetaStatement(`rev:${r.domain}`, String(r.rev));
      },
    },
  ];
}

/** A release's rows by table, made item by item and written ROWS_PER_STATEMENT at a time. */
function* releaseRows(r: BundledRelease): Generator<StepYield, void, Rec[]> {
  const { parent, children } = CATALOG_TABLES[r.domain];
  const tables = [parent, ...children];
  const waiting = new Map<string, Rec[]>(tables.map((t) => [t, []]));
  for (const item of r.items()) {
    for (const [t, rows] of Object.entries(item)) {
      const list = waiting.get(t);
      if (!list) throw new Error(`A ${r.domain} release can't hold rows of ${t}`);
      list.push(...rows);
      if (list.length >= ROWS_PER_STATEMENT) {
        yield* upsertRows(t, list);
        waiting.set(t, []);
      }
    }
    yield SLICE;
  }
  for (const t of tables) if (waiting.get(t)!.length) yield* upsertRows(t, waiting.get(t)!);
}

/**
 * Rows written as applyRelease's upsertStored writes them, ROWS_PER_STATEMENT at a time (rows naming
 * the same columns share a statement). Each goes as JSON text, which keeps a string, a number and
 * null as they are; any other stored value (bytes) has no JSON form, so it throws.
 */
function* upsertRows(t: string, rows: readonly Rec[]): Generator<StepYield, void, Rec[]> {
  const key = keyColumns(t);
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    const groups = new Map<string, { cols: string[]; values: SqlValue[][] }>();
    const chunk = rows.slice(i, i + ROWS_PER_STATEMENT);
    for (let j = 0; j < chunk.length; j++) {
      const s = toStored(t, chunk[j]!);
      const cols = Object.keys(s);
      for (const c of cols) {
        const v = s[c];
        if (v !== null && typeof v !== 'string' && typeof v !== 'number') throw new Error(`${t}.${c} holds a ${v instanceof Uint8Array ? 'byte array' : typeof v}, which bundled rows can't carry (JSON text holds strings, numbers and null)`);
      }
      const sig = cols.join(',');
      let g = groups.get(sig);
      if (!g) groups.set(sig, (g = { cols, values: [] }));
      g.values.push(cols.map((c) => s[c] as SqlValue));
      if ((j + 1) % ROWS_PER_SLICE === 0) yield SLICE;
    }
    for (const { cols, values } of groups.values()) {
      const rest = cols.filter((c) => !key.includes(c));
      yield {
        sql:
          `INSERT INTO cat."${t}" (${cols.map((c) => `"${c}"`).join(', ')}) SELECT ${cols.map((_, j) => `json_extract(value, '$[${j}]')`).join(', ')} FROM json_each(?) WHERE true` +
          ` ON CONFLICT (${key.map((c) => `"${c}"`).join(', ')}) DO ${rest.length ? `UPDATE SET ${rest.map((c) => `"${c}" = excluded."${c}"`).join(', ')}` : 'NOTHING'}`,
        params: [JSON.stringify(values)],
      };
    }
  }
}

/** The exercise search rows of every exercise (applyRelease's, for all at once). */
function* indexExercisesStatements(): Generator<StepYield, void, Rec[]> {
  yield { sql: 'DELETE FROM cat.exercise_search' };
  yield {
    sql: `INSERT INTO cat.exercise_search (exercise_id, name, aliases)
      SELECT e.id, e.name, coalesce((SELECT group_concat(a.alias, char(10)) FROM cat.exercise_aliases a WHERE a.exercise_id = e.id), '') FROM cat.exercises e`,
  };
}

/** A pack copied in: one step per table, then its search indexes and release number. */
function packSteps(p: ReadPack, alias: string): CatalogStep[] {
  const { parent, children } = CATALOG_TABLES[p.domain];
  const attach = [{ alias, path: p.path }];
  const tables = [parent, ...children];
  return [
    ...tables.map((t) => ({
      name: `${p.domain}:${t}`,
      attach,
      *statements(): Generator<StepYield, void, Rec[]> {
        // Stored columns only: generated ones (a catalogue reference's owner) are computed again.
        const cols = (yield { sql: `SELECT name FROM pragma_table_xinfo(?, 'cat') WHERE hidden = 0`, params: [t], read: true }).map((c) => `"${String(c.name)}"`).join(', ');
        yield { sql: `INSERT INTO cat."${t}" (${cols}) SELECT ${cols} FROM ${alias}."${t}"` };
      },
    })),
    {
      name: `${p.domain}:search`,
      *statements(): Generator<StepYield, void, Rec[]> {
        if (p.domain === 'foods') yield* indexFoodsStatements();
        else yield* indexExercisesStatements();
        yield setMetaStatement(`rev:${p.domain}`, String(p.rev));
      },
    },
  ];
}

function* indexFoodsStatements(): Generator<StepYield, void, Rec[]> {
  yield { sql: 'DELETE FROM cat.food_search' };
  yield { sql: 'DELETE FROM cat.food_trigram' };
  yield { sql: `INSERT INTO cat.food_search (food_id, name, aliases) SELECT id, name, aliases FROM (${foodSearchRows('')})` };
  yield { sql: `INSERT INTO cat.food_trigram (food_id, text) SELECT id, name || char(10) || aliases FROM (${foodSearchRows('')})` };
}

const PACK_ALIAS = 'pack';
/** What a pack holds, from its `pack_meta`; a pack built for another layout or holding another domain is a build fault. */
function readPack(p: CatalogPack, rows: readonly Rec[]): ReadPack {
  const meta = Object.fromEntries(rows.map((m) => [String(m.key), String(m.value)]));
  if (meta.schema_hash !== CATALOG_SCHEMA_HASH) throw new Error(`The ${meta.domain} pack was built for catalogue layout ${meta.schema_hash}, this app has ${CATALOG_SCHEMA_HASH}`);
  if (meta.domain !== p.domain) throw new Error(`The pack at ${p.path} holds ${meta.domain}, not ${p.domain}`);
  const rev = Number(meta.rev);
  if (!Number.isInteger(rev) || !meta.hash) throw new Error(`The pack at ${p.path} names no release (rev ${meta.rev}, hash ${meta.hash})`);
  return { ...p, rev, hash: meta.hash };
}
const READ_PACK = `SELECT key, value FROM ${PACK_ALIAS}.pack_meta`;

/**
 * Runs the steps left on a synchronous connection with `cat` attached (Node: tests and scripts; the
 * phone uses prepareCatalogAsync, the same steps). Returns the catalogue tables it filled ([] when the
 * catalogue was this build's already).
 */
export function prepareCatalogSync(sql: SqlDb, bundled: () => readonly BundledRelease[], packs: readonly CatalogPack[]): string[] {
  sql.execSync(CAT_META);
  const meta = new Map(sql.getAllSync<{ key: string; value: string }>(READ_CAT_META.sql).map((m) => [m.key, m.value]));
  if (meta.get('schema_hash') === CATALOG_SCHEMA_HASH) return [];
  const read = packs.map((p) => {
    sql.runSync(`ATTACH DATABASE ? AS ${PACK_ALIAS}`, p.path);
    return finallyBoth(() => readPack(p, sql.getAllSync<Rec>(READ_PACK)), () => sql.execSync(`DETACH DATABASE ${PACK_ALIAS}`), `Reading the pack at ${p.path} failed, and detaching it failed too`);
  });
  const work = catalogWork(meta, bundled, read)!;
  const run = (s: StepYield): Rec[] => {
    if (s === SLICE) return [];
    if (s.read) return sql.getAllSync<Rec>(s.sql, ...(s.params ?? []));
    sql.runSync(s.sql, ...(s.params ?? []));
    return [];
  };
  const fk = sql.getFirstSync<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys ?? 0;
  sql.execSync('PRAGMA foreign_keys = OFF');
  finallyBoth(
    () => {
      for (const step of work.steps.slice(work.done)) runStepSync(sql, step, run);
    },
    () => sql.execSync(`PRAGMA foreign_keys = ${fk ? 'ON' : 'OFF'}`),
    'Making the catalogue failed, and setting foreign keys back failed too',
  );
  return [...CATALOG_DB_TABLES];
}

function runStepSync(sql: SqlDb, step: CatalogStep, run: (s: StepYield) => Rec[]): void {
  for (const a of step.attach ?? []) sql.runSync(`ATTACH DATABASE ? AS ${a.alias}`, a.path);
  finallyBoth(
    () => {
      sql.execSync('BEGIN');
      undoOnFailure(
        () => {
          const g = step.statements();
          for (let r = g.next([]); !r.done; r = g.next(run(r.value)));
          sql.execSync('COMMIT');
        },
        () => sql.execSync('ROLLBACK'),
        `The catalogue step ${step.name} failed, and rolling it back failed too`,
      );
    },
    () => {
      forgetCatalogRevs(sql);
      for (const a of step.attach ?? []) sql.execSync(`DETACH DATABASE ${a.alias}`);
    },
    `The catalogue step ${step.name} failed, and detaching its files failed too`,
  );
}

/**
 * The same steps with expo-sqlite's async API (the phone): each statement runs on the module's
 * thread and the JS thread only makes the next batch, giving the thread back at a SLICE once SLICE_MS
 * has gone since it last did, so screens keep drawing. `db` has `cat` attached and nothing else uses
 * it meanwhile. `bundled` and `packs` are asked for only when there is work. Hears each step done
 * (`done` of `total`).
 */
export async function prepareCatalogAsync(
  db: AsyncSqlDb,
  bundled: () => readonly BundledRelease[],
  packs: () => Promise<readonly CatalogPack[]>,
  o: {
    progress?: (p: { done: number; total: number; step: string }) => void;
    /** The clock slices are timed by, and how the thread is given back (tests). */
    now?: () => number;
    nextTurn?: () => Promise<void>;
  } = {},
): Promise<string[]> {
  const progress = o.progress ?? (() => {});
  const now = o.now ?? (() => performance.now());
  const nextTurn = o.nextTurn ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  await db.execAsync(CAT_META);
  const meta = new Map((await db.getAllAsync<{ key: string; value: string }>(READ_CAT_META.sql)).map((m) => [m.key, m.value]));
  if (meta.get('schema_hash') === CATALOG_SCHEMA_HASH) return [];
  // Only now are the bundled files read: a made catalogue never needs them.
  const read: ReadPack[] = [];
  for (const p of await packs()) {
    await db.runAsync(`ATTACH DATABASE ? AS ${PACK_ALIAS}`, p.path);
    read.push(
      await finallyBothAsync(
        async () => readPack(p, await db.getAllAsync<Rec>(READ_PACK)),
        () => db.execAsync(`DETACH DATABASE ${PACK_ALIAS}`),
        `Reading the pack at ${p.path} failed, and detaching it failed too`,
      ),
    );
  }
  const work = catalogWork(meta, bundled, read)!;
  // When the JS thread was last given back (a statement awaited, or a turn at a SLICE).
  let since = now();
  const run = async (s: StepYield): Promise<Rec[]> => {
    if (s === SLICE) {
      if (now() - since >= SLICE_MS) {
        await nextTurn();
        since = now();
      }
      return [];
    }
    const out = s.read ? await db.getAllAsync<Rec>(s.sql, ...(s.params ?? [])) : (await db.runAsync(s.sql, ...(s.params ?? [])), []);
    since = now();
    return out;
  };
  const total = work.steps.length;
  progress({ done: work.done, total, step: work.steps[work.done]!.name });
  const fk = (await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys'))?.foreign_keys ?? 0;
  await db.execAsync('PRAGMA foreign_keys = OFF');
  await finallyBothAsync(
    async () => {
      for (let i = work.done; i < total; i++) {
        await runStepAsync(db, work.steps[i]!, run);
        progress({ done: i + 1, total, step: work.steps[i]!.name });
      }
    },
    () => db.execAsync(`PRAGMA foreign_keys = ${fk ? 'ON' : 'OFF'}`),
    'Making the catalogue failed, and setting foreign keys back failed too',
  );
  return [...CATALOG_DB_TABLES];
}

async function runStepAsync(db: AsyncSqlDb, step: CatalogStep, run: (s: StepYield) => Promise<Rec[]>): Promise<void> {
  for (const a of step.attach ?? []) await db.runAsync(`ATTACH DATABASE ? AS ${a.alias}`, a.path);
  await finallyBothAsync(
    async () => {
      await db.execAsync('BEGIN');
      await undoOnFailureAsync(
        async () => {
          const g = step.statements();
          for (let r = g.next([]); !r.done; r = g.next(await run(r.value)));
          await db.execAsync('COMMIT');
        },
        () => db.execAsync('ROLLBACK'),
        `The catalogue step ${step.name} failed, and rolling it back failed too`,
      );
    },
    async () => {
      for (const a of step.attach ?? []) await db.execAsync(`DETACH DATABASE ${a.alias}`);
    },
    `The catalogue step ${step.name} failed, and detaching its files failed too`,
  );
}

/** Whether `cat` is this build's catalogue, made to the end (a user's file opens only over one). */
export function catalogReady(sql: SqlDb): boolean {
  return catMeta(sql, 'schema_hash') === CATALOG_SCHEMA_HASH;
}

/** The food search rows (archived foods are not searched), of the foods `where` picks ('' for all). */
const foodSearchRows = (where: string) => `SELECT f.id AS id, r.name AS name, coalesce((SELECT group_concat(a.alias, char(10)) FROM cat.food_aliases a WHERE a.owner_id = f.owner_id AND a.food_id = f.id), '') AS aliases
    FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
    WHERE f.archived_at IS NULL ${where}`;

/** Rebuilds the food search rows of these foods (a release's changed items). */
function indexFoods(sql: SqlDb, ids: readonly string[]): void {
  const where = `AND f.id IN (SELECT value FROM json_each(?))`;
  const list = JSON.stringify(ids);
  sql.runSync('DELETE FROM cat.food_search WHERE food_id IN (SELECT value FROM json_each(?))', list);
  sql.runSync('DELETE FROM cat.food_trigram WHERE food_id IN (SELECT value FROM json_each(?))', list);
  sql.runSync(`INSERT INTO cat.food_search (food_id, name, aliases) SELECT id, name, aliases FROM (${foodSearchRows(where)})`, list);
  sql.runSync(`INSERT INTO cat.food_trigram (food_id, text) SELECT id, name || char(10) || aliases FROM (${foodSearchRows(where)})`, list);
}

/**
 * Applies one release inside the caller's transaction: each changed item is replaced whole (its old
 * children go, the release's come in). Returns the tables it wrote. A release no newer than what
 * the device holds changes nothing.
 */
export function applyRelease(sql: SqlDb, r: CatalogRelease): string[] {
  const { parent, key, children } = CATALOG_TABLES[r.domain];
  if (r.rev <= catalogRev(sql, r.domain) && !(r.tables[parent]?.length ?? 0)) return [];
  const parents = r.tables[parent] ?? [];
  for (const p of parents) {
    for (const child of children) sql.runSync(`DELETE FROM cat."${child}" WHERE owner_id = ? AND "${key}" = ?`, CATALOGUE_ACCOUNT, p.id as SqlValue);
    upsertStored(sql, parent, p, 'cat');
  }
  for (const child of children) for (const row of r.tables[child] ?? []) upsertStored(sql, child, row, 'cat');
  if (r.domain === 'foods' && parents.length) indexFoods(sql, parents.map((p) => String(p.id)));
  if (r.domain === 'exercises') {
    for (const p of parents) {
      sql.runSync('DELETE FROM cat.exercise_search WHERE exercise_id = ?', p.id as SqlValue);
      const aliases = (r.tables.exercise_aliases ?? []).filter((a) => a.exercise_id === p.id).map((a) => String(a.alias));
      sql.runSync('INSERT INTO cat.exercise_search (exercise_id, name, aliases) VALUES (?, ?, ?)', p.id as SqlValue, p.name as SqlValue, aliases.join('\n'));
    }
  }
  setCatalogRev(sql, r.domain, Math.max(r.rev, catalogRev(sql, r.domain)));
  return parents.length ? [parent, ...children] : [];
}

// ── the bundled release ─────────────────────────────────────────────────────────────────────────

/** The exercise catalogue as the app bundles it (scripts/catalog/build.ts writes it). */
export interface BundledExercises {
  version: number;
  exercises: readonly Exercise[];
  /** Left the catalogue in an earlier release: kept, archived, so old workouts still name them. */
  retired?: readonly Exercise[];
}
/** Meaning-search vectors made for the bundled release (scripts/catalog/vectors.ts). */
export interface BundledVectors {
  model: string;
  version: number;
  rows: Readonly<Record<string, { scale: number; data: string; textHash: string }>>;
}

/**
 * The archive time a bundled retired exercise carries: the server stamps the seed's run time, which
 * the bundle can't know; the next release from the server brings the real one if the row changes.
 */
const BUNDLED_ARCHIVE_TIME = '1970-01-01T00:00:00.000Z';

/**
 * The bundled exercise catalogue as release `version`, exercise by exercise in the API's row shape
 * (the same rows the seed writes): each exercise is made into rows only when the step writing them
 * reaches it, so the work comes in slices (catalogWork).
 */
export function bundledExercises(base: BundledExercises, vectors: BundledVectors | null): BundledRelease {
  const item = (doc: Exercise, retired: boolean): Record<string, Rec[]> => {
    const rows = exerciseAggregate.toRows(CATALOGUE_ACCOUNT, doc, {});
    const e = rows.exercises![0]!;
    const out: Record<string, Rec[]> = {
      exercises: [{ ...e, image_path: doc.imagePath, replaced_by_id: doc.replacedBy ?? null, catalog_rev: base.version, archived_at: retired ? BUNDLED_ARCHIVE_TIME : null, seq: 0, version: 0 }],
    };
    for (const [t, list] of Object.entries(rows)) if (t !== 'exercises') out[t] = list.map((r) => ({ ...r, seq: 0 }));
    const v = vectors?.rows[doc.id];
    if (v && !retired) out.exercise_search_vectors = [{ owner_id: CATALOGUE_ACCOUNT, exercise_id: doc.id, model: vectors!.model, text_hash: v.textHash, scale: v.scale, data: v.data }];
    return out;
  };
  return {
    domain: 'exercises',
    rev: base.version,
    *items() {
      for (const d of base.exercises) yield item(d, false);
      for (const d of base.retired ?? []) yield item(d, true);
    },
  };
}

/** The bundled exercise catalogue as one release since 0, all its rows at once (tests, and the per-row path applyRelease takes). */
export function bundledExerciseRelease(base: BundledExercises, vectors: BundledVectors | null): CatalogRelease {
  const tables: Record<string, Rec[]> = Object.fromEntries([CATALOG_TABLES.exercises.parent, ...CATALOG_TABLES.exercises.children].map((t) => [t, []]));
  for (const item of bundledExercises(base, vectors).items()) for (const [t, rows] of Object.entries(item)) tables[t]!.push(...rows);
  return { domain: 'exercises', rev: base.version, since: 0, tables };
}
