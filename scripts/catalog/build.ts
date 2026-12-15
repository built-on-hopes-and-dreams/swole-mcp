// Builds every derived form of the exercise catalogue from data/exercises/exercises.json:
//   data/exercises/catalog-version.json        {version, hash}: version bumps when content changes
//   supabase/seeds/exercises-v<N>.sql          full upsert + tombstones, stamped rev = N
//   apps/mobile/src/features/exercises/catalog-snapshot.json   bundled base the phone starts from
// data/exercises/replacements.json ({retired id: id that replaces it}) stamps `replacedBy` on
// exercises that left the catalogue (design doc: slugs are never renamed, a retired one gets
// replaced_by); the seed writes it into the retired row, which every phone pulls.
// Run: npm run catalog:build   (check: npm run catalog:check, also covered by npm test)
// Seed files get a new name per version because `supabase db push --include-seed` never re-runs
// a seed file it has already applied, even when its contents change (docs/memory.md).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exerciseFromCatalogSource, type CatalogSourceRow, type Exercise } from '@swole/shared';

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

/** Stable JSON: keys in insertion order from the schema parse, rows sorted by id. */
function canonical(docs: Exercise[], replacements: Record<string, string>): string {
  // No replacements: the same text as before they existed, so adding the file alone bumps nothing.
  return Object.keys(replacements).length ? JSON.stringify({ docs, replacements }) : JSON.stringify(docs);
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
  files[join(SEED_DIR, `exercises-v${version}.sql`)] = seedSql(version, docs, retiredDocs);
  files[SNAPSHOT] = `${JSON.stringify({ version, exercises: docs, retired: retiredDocs })}\n`;
  return { version, hash, docs, retired: retiredDocs, files };
}

export function seedSql(version: number, docs: Exercise[], retired: Exercise[]): string {
  const body = JSON.stringify(docs);
  const gone = JSON.stringify(retired);
  if (body.includes('$catalog$') || gone.includes('$catalog$')) throw new Error('catalogue text contains the dollar-quote tag');
  return `-- GENERATED by scripts/catalog/build.ts from data/exercises/exercises.json. Do not edit.
-- Catalogue version ${version}: upserts every row whose doc changed (rev = ${version}) and tombstones
-- catalogue rows that left the source. Safe to run any number of times.
drop table if exists pg_temp.catalog_seed;
create temporary table catalog_seed as
  select d->>'id' as id, d as doc
  from jsonb_array_elements($catalog$${body}$catalog$::jsonb) as d;

insert into public.exercises (id, owner_id, doc, rev, updated_at)
select s.id, null, s.doc, ${version}, now() from catalog_seed s
on conflict (id) do update
  set doc = excluded.doc, rev = excluded.rev, updated_at = now(), deleted_at = null
  where public.exercises.owner_id is null
    and (public.exercises.doc is distinct from excluded.doc or public.exercises.deleted_at is not null);

-- Retired rows get their doc as the snapshot has it (with replacedBy when one took their place), so phones pull a change.
update public.exercises e
  set doc = r.d, deleted_at = coalesce(e.deleted_at, now()), updated_at = now(), rev = ${version}
  from jsonb_array_elements($catalog$${gone}$catalog$::jsonb) as r(d)
  where e.id = r.d->>'id' and e.owner_id is null
    and not exists (select 1 from catalog_seed s where s.id = e.id)
    and (e.doc is distinct from r.d or e.deleted_at is null);

update public.exercises e
  set deleted_at = now(), updated_at = now(), rev = ${version}
  where e.owner_id is null and e.deleted_at is null
    and not exists (select 1 from catalog_seed s where s.id = e.id);

drop table catalog_seed;
`;
}

/** Files that differ from what is on disk (empty = in sync). */
export function staleFiles(build: CatalogBuild): string[] {
  const stale = Object.entries(build.files)
    .filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text)
    .map(([path]) => path);
  const keep = `exercises-v${build.version}.sql`;
  if (existsSync(SEED_DIR)) {
    for (const f of readdirSync(SEED_DIR)) if (/^exercises-v\d+\.sql$/.test(f) && f !== keep) stale.push(join(SEED_DIR, f));
  }
  return stale;
}

function write(build: CatalogBuild) {
  mkdirSync(SEED_DIR, { recursive: true });
  for (const f of readdirSync(SEED_DIR)) {
    if (/^exercises-v\d+\.sql$/.test(f) && f !== `exercises-v${build.version}.sql`) rmSync(join(SEED_DIR, f));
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
