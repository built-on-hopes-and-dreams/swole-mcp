// Shared by the db generators (build spec §10.2): paths, GENERATED-block replacement, and the
// write-or-check driver every generator uses. `npm run db:check` runs them all in check mode.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BASELINE = join(ROOT, 'supabase/migrations/20261220000000_baseline.sql');
export const MIGRATIONS = join(ROOT, 'supabase/migrations');
export const SEED_DIR = join(ROOT, 'supabase/seeds');
export const SHARED_DB = join(ROOT, 'packages/shared/src/db');

/** What a generator produces: files to write whole, and files to delete (left over from an older run). */
export interface Output {
  files: Record<string, string>;
  remove?: string[];
}

/** Replace the lines between `-- BEGIN GENERATED <name>` and `-- END GENERATED <name>` (markers kept). */
export function replaceBlock(text: string, name: string, body: string): string {
  const lines = text.split('\n');
  const begin = lines.findIndex((l) => l.trim().startsWith(`-- BEGIN GENERATED ${name}`) && isMarker(l, 'BEGIN', name));
  const end = lines.findIndex((l) => isMarker(l, 'END', name));
  if (begin < 0 || end < 0 || end < begin) throw new Error(`no GENERATED block "${name}"`);
  return [...lines.slice(0, begin + 1), ...body.replace(/\n$/, '').split('\n'), ...lines.slice(end)].join('\n');
}

function isMarker(line: string, which: 'BEGIN' | 'END', name: string): boolean {
  const t = line.trim();
  const head = `-- ${which} GENERATED ${name}`;
  return t === head || t.startsWith(`${head} `);
}

/** Files that differ from what is on disk, plus leftovers to remove (empty = in sync). */
export function stale(out: Output): string[] {
  const s = Object.entries(out.files)
    .filter(([p, text]) => !existsSync(p) || readFileSync(p, 'utf8') !== text)
    .map(([p]) => p);
  for (const p of out.remove ?? []) if (existsSync(p)) s.push(p);
  return s;
}

export function write(out: Output) {
  for (const p of out.remove ?? []) if (existsSync(p)) rmSync(p);
  for (const [p, text] of Object.entries(out.files)) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
}

export const rel = (p: string) => relative(ROOT, p);

/** CLI driver: `--check` reports stale files and exits 1, otherwise writes. */
export async function main(name: string, make: () => Output | Promise<Output>, url: string) {
  if (!process.argv[1] || fileURLToPath(url) !== process.argv[1]) return;
  const out = await make();
  if (process.argv.includes('--check')) {
    const s = stale(out);
    if (s.length) {
      console.error(`${name}: generated files are stale; run \`npm run ${name}\`:\n  ${s.map(rel).join('\n  ')}`);
      process.exit(1);
    }
    console.log(`${name}: in sync.`);
  } else {
    write(out);
    console.log(`${name}: wrote ${Object.keys(out.files).map(rel).join(', ')}`);
  }
}

/** SQL string literal. */
export const lit = (v: string | number | boolean | null | undefined): string =>
  v == null ? 'null' : typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v);

export const readBaseline = () => readFileSync(BASELINE, 'utf8');
export const listSeeds = () => (existsSync(SEED_DIR) ? readdirSync(SEED_DIR) : []);
