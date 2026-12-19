// Builds every derived form of the exercise catalogue from data/exercises/exercises.json:
//   data/exercises/catalog-version.json        {version, hash}: version bumps when content changes
//   supabase/seeds/10_exercises_v<N>.sql       rows of app.exercises and its child tables (catalogue
//                                              account), changed ones stamped catalog_rev = N; release N
//   apps/mobile/src/features/exercises/catalog-snapshot.json   bundled base the phone starts from
// data/exercises/replacements.json ({retired id: id that replaces it}) stamps `replacedBy` on
// exercises that left the catalogue (design doc: slugs are never renamed, a retired one gets
// replaced_by); the seed writes it into the retired row (archived, replaced_by_id), which every phone pulls.
// Run: npm run catalog:build   (check: npm run catalog:check, also covered by npm test)
// Seed files get a new name per version because `supabase db push --include-seed` never re-runs
// a seed file it has already applied, even when its contents change (docs/memory.md).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOGUE_ACCOUNT, exerciseFromCatalogSource, type CatalogSourceRow, type Exercise } from '@swole/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = join(root, 'data/exercises/exercises.json');
const REPLACEMENTS = join(root, 'data/exercises/replacements.json');
const VERSION_FILE = join(root, 'data/exercises/catalog-version.json');
const SEED_DIR = join(root, 'supabase/seeds');
const SNAPSHOT = join(root, 'apps/mobile/src/features/exercises/catalog-snapshot.json');

export interface CatalogBuild {
  version: number;
  hash: string;
  docs: Exercise[];
  /** Exercises that left the source in an earlier version: shipped as deleted, so old workouts still name them. */
  retired: Exercise[];
  files: Record<string, string>;
}

/**
 * How the seed stores the catalogue. Part of the hash, so a new storage shape is a new release:
 * `rows` (ADR 0047) made release 5, the first in relational rows.
 */
const SEED_FORMAT = 'rows';

/** Stable JSON: keys in insertion order from the schema parse, rows sorted by id. */
function canonical(docs: Exercise[], replacements: Record<string, string>): string {
  return JSON.stringify({ format: SEED_FORMAT, docs, replacements });
}

/** Retired id → the current exercise that replaces it, checked against the catalogue. */
function readReplacements(current: Set<string>, retired: Set<string>): Record<string, string> {
  return existsSync(REPLACEMENTS) ? checkReplacements(JSON.parse(readFileSync(REPLACEMENTS, 'utf8')) as unknown, current, retired) : {};
}

export function checkReplacements(raw: unknown, current: Set<string>, retired: Set<string>): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('replacements.json must be an object {retiredId: currentId}');
  const out: Record<string, string> = {};
  for (const [from, to] of Object.entries(raw as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (typeof to !== 'string') throw new Error(`replacements.json: ${from} must map to an exercise id`);
    if (current.has(from)) throw new Error(`replacements.json: ${from} is still in the catalogue; only a retired exercise is replaced`);
    if (!retired.has(from)) throw new Error(`replacements.json: ${from} was never in the catalogue`);
    if (!current.has(to)) throw new Error(`replacements.json: ${from} → ${to}, which is not in the catalogue`);
    out[from] = to;
  }
  return out;
}

export function buildCatalog(): CatalogBuild {
  const src = JSON.parse(readFileSync(SOURCE, 'utf8')) as { exercises: CatalogSourceRow[] };
  const docs = src.exercises.map(exerciseFromCatalogSource).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Everything the last snapshot shipped (current or retired) that the source no longer has.
  const last = existsSync(SNAPSHOT)
    ? (JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as { exercises: Exercise[]; retired?: Exercise[] })
    : { exercises: [], retired: [] };
  const current = new Set(docs.map((d) => d.id));
  const retired = new Map<string, Exercise>();
  for (const d of [...(last.retired ?? []), ...last.exercises]) if (!current.has(d.id)) retired.set(d.id, d);
  const replacements = readReplacements(current, new Set(retired.keys()));
  const retiredDocs = [...retired.values()]
    .map((d) => {
      const { replacedBy: _, ...rest } = d;
      return replacements[d.id] ? { ...rest, replacedBy: replacements[d.id] } : rest;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const hash = createHash('sha256').update(canonical(docs, replacements)).digest('hex').slice(0, 16);
  const prev = existsSync(VERSION_FILE)
    ? (JSON.parse(readFileSync(VERSION_FILE, 'utf8')) as { version: number; hash: string })
    : { version: 0, hash: '' };
  const version = prev.hash === hash ? prev.version : prev.version + 1;

  const files: Record<string, string> = {};
  files[VERSION_FILE] = `${JSON.stringify({ version, hash }, null, 2)}\n`;
  files[join(SEED_DIR, seedName(version))] = seedSql(version, docs, retiredDocs);
  files[SNAPSHOT] = `${JSON.stringify({ version, exercises: docs, retired: retiredDocs })}\n`;
  return { version, hash, docs, retired: retiredDocs, files };
}

export const seedName = (version: number) => `10_exercises_v${version}.sql`;
const SEED_FILE = /^(10_exercises_v\d+|exercises-v\d+)\.sql$/;

/** One exercise as rows of app.exercises and its six child tables (column names as in the baseline). */
export function exerciseRows(doc: Exercise, retired: boolean) {
  const unique = <T>(what: string, xs: readonly T[]) => {
    if (new Set(xs).size !== xs.length) throw new Error(`${doc.id}: ${what} lists a value twice`);
    return xs;
  };
  if (doc.aliases.some((a) => a.length === 0)) throw new Error(`${doc.id}: an empty alias`);
  if (doc.muscles.some((m) => m.share <= 0)) throw new Error(`${doc.id}: a muscle share of 0`);
  const extra = Object.keys(doc.defaults).filter((m) => !doc.metrics.includes(m as never));
  if (extra.length) throw new Error(`${doc.id}: starting values for columns it doesn't have (${extra.join(', ')})`);
  const defaults = doc.defaults as Record<string, number | undefined>;
  return {
    exercise: {
      id: doc.id,
      name: doc.name,
      body_fraction: doc.bodyFraction,
      movement_pattern_id: doc.movementPattern,
      default_set_count: doc.defaultSetCount,
      description: doc.description,
      image_path: doc.imagePath,
      forked_from_id: doc.forkedFromId,
      replaced_by_id: doc.replacedBy ?? null,
      retired,
    },
    aliases: unique('aliases', doc.aliases).map((alias) => ({ exercise_id: doc.id, alias })),
    muscles: unique('muscles', doc.muscles.map((m) => m.slug)).map((slug, i) => ({ exercise_id: doc.id, muscle_id: slug, share: doc.muscles[i]!.share })),
    categories: unique('categories', doc.categories).map((category_id) => ({ exercise_id: doc.id, category_id })),
    equipment: unique('equipment', doc.equipment).map((equipment_id) => ({ exercise_id: doc.id, equipment_id })),
    metrics: unique('metrics', doc.metrics).map((metric_id, position) => ({ exercise_id: doc.id, metric_id, position, default_value: defaults[metric_id] ?? null })),
    setTypes: unique('set types', doc.setTypes).map((set_type_id) => ({ exercise_id: doc.id, set_type_id })),
  };
}

/** Child tables: seed table, target table, columns (exercise_id first) and their types. */
const CHILDREN = [
  { key: 'aliases', table: 'exercise_aliases', cols: { exercise_id: 'text', alias: 'text' } },
  { key: 'muscles', table: 'exercise_muscles', cols: { exercise_id: 'text', muscle_id: 'text', share: 'double precision' } },
  { key: 'categories', table: 'exercise_category_links', cols: { exercise_id: 'text', category_id: 'text' } },
  { key: 'equipment', table: 'exercise_equipment', cols: { exercise_id: 'text', equipment_id: 'text' } },
  { key: 'metrics', table: 'exercise_metrics', cols: { exercise_id: 'text', metric_id: 'text', position: 'smallint', default_value: 'double precision' } },
  { key: 'setTypes', table: 'exercise_set_types', cols: { exercise_id: 'text', set_type_id: 'text' } },
] as const;
const EXERCISE_COLS = {
  id: 'text', name: 'text', body_fraction: 'double precision', movement_pattern_id: 'text', default_set_count: 'smallint',
  description: 'text', image_path: 'text', forked_from_id: 'text', replaced_by_id: 'text', retired: 'boolean',
} as const;

export function seedSql(version: number, docs: Exercise[], retired: Exercise[]): string {
  const all = [...docs.map((d) => exerciseRows(d, false)), ...retired.map((d) => exerciseRows(d, true))];
  const cat = `'${CATALOGUE_ACCOUNT}'`;
  const json = (rows: unknown[]) => {
    const text = JSON.stringify(rows);
    if (text.includes('$catalog$')) throw new Error('catalogue text contains the dollar-quote tag');
    return `$catalog$${text}$catalog$::jsonb`;
  };
  const recordset = (name: string, rows: unknown[], cols: Record<string, string>) =>
    `create temporary table ${name} on commit drop as\n  select * from jsonb_to_recordset(${json(rows)}) as x(${Object.entries(cols).map(([c, t]) => `"${c}" ${t}`).join(', ')});`;
  const quoted = (cols: readonly string[]) => cols.map((c) => `"${c}"`).join(', ');
  const exCols = Object.keys(EXERCISE_COLS).filter((c) => c !== 'id' && c !== 'retired');
  const childDiff = CHILDREN.map((ch) => {
    const cols = quoted(Object.keys(ch.cols));
    return `  select exercise_id from (
    (select ${cols} from seed_${ch.table} except select ${cols} from app.${ch.table} where owner_id = ${cat})
    union all
    (select ${cols} from app.${ch.table} where owner_id = ${cat} and exercise_id in (select id from seed_exercises) except select ${cols} from seed_${ch.table})) d`;
  }).join('\n  union\n');
  const childWrites = CHILDREN.map((ch) => {
    const cols = quoted(Object.keys(ch.cols));
    return `delete from app.${ch.table} t using seed_changed c where t.owner_id = ${cat} and t.exercise_id = c.id;
insert into app.${ch.table} (owner_id, ${cols}) select ${cat}, ${Object.keys(ch.cols).map((c) => `x."${c}"`).join(', ')} from seed_${ch.table} x join seed_changed c on c.id = x.exercise_id;`;
  }).join('\n');
  return `-- GENERATED by scripts/catalog/build.ts from data/exercises/exercises.json. Do not edit.
-- Catalogue release ${version} (ADR 0051): rows of app.exercises and its child tables, owned by the
-- catalogue account. An exercise that is new or whose row or children changed is written with
-- catalog_rev = ${version} and its children replaced; a retired one keeps its row, archived, with the
-- exercise that replaced it; one that left the source unlisted is archived. Safe to run any number of
-- times: a second run changes nothing. Run as the migration owner (catalogue rows are not change-logged).
begin;
${recordset('seed_exercises', all.map((r) => r.exercise), EXERCISE_COLS)}
${CHILDREN.map((ch) => recordset(`seed_${ch.table}`, all.flatMap((r) => r[ch.key] as unknown[]), ch.cols)).join('\n')}

create temporary table seed_changed on commit drop as
  select s.id from seed_exercises s left join app.exercises e on e.owner_id = ${cat} and e.id = s.id
  where e.id is null
     or (${exCols.map((c) => `e."${c}"`).join(', ')}, e.archived_at is not null)
        is distinct from (${exCols.map((c) => `s."${c}"`).join(', ')}, s.retired)
  union
${childDiff};

insert into app.catalog_releases (domain, rev) values ('exercises', ${version}) on conflict do nothing;

insert into app.exercises (owner_id, id, ${quoted(exCols)}, catalog_rev, archived_at)
select ${cat}, s.id, ${exCols.map((c) => `s."${c}"`).join(', ')}, ${version}, case when s.retired then now() end
from seed_exercises s join seed_changed c on c.id = s.id
on conflict (owner_id, id) do update
  set ${exCols.map((c) => `"${c}" = excluded."${c}"`).join(', ')}, catalog_rev = excluded.catalog_rev,
      archived_at = case when excluded.archived_at is null then null else coalesce(app.exercises.archived_at, excluded.archived_at) end;

${childWrites}

update app.exercises e set archived_at = now(), catalog_rev = ${version}
  where e.owner_id = ${cat} and e.archived_at is null and not exists (select 1 from seed_exercises s where s.id = e.id);
commit;
`;
}

/** Files that differ from what is on disk (empty = in sync). */
export function staleFiles(build: CatalogBuild): string[] {
  const stale = Object.entries(build.files)
    .filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text)
    .map(([path]) => path);
  const keep = seedName(build.version);
  if (existsSync(SEED_DIR)) {
    for (const f of readdirSync(SEED_DIR)) if (SEED_FILE.test(f) && f !== keep) stale.push(join(SEED_DIR, f));
  }
  return stale;
}

function write(build: CatalogBuild) {
  mkdirSync(SEED_DIR, { recursive: true });
  for (const f of readdirSync(SEED_DIR)) {
    if (SEED_FILE.test(f) && f !== seedName(build.version)) rmSync(join(SEED_DIR, f));
  }
  for (const [path, text] of Object.entries(build.files)) writeFileSync(path, text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const build = buildCatalog();
  if (process.argv.includes('--check')) {
    const stale = staleFiles(build);
    if (stale.length) {
      console.error(`Catalogue outputs are stale; run \`npm run catalog:build\`:\n  ${stale.join('\n  ')}`);
      process.exit(1);
    }
    console.log(`Catalogue v${build.version} (${build.docs.length} exercises) is in sync.`);
  } else {
    write(build);
    console.log(`Catalogue v${build.version}: ${build.docs.length} exercises, hash ${build.hash}.`);
  }
}
