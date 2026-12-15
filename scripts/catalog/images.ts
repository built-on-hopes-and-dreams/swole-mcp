// Mirrors the catalogue photos into the public `exercise-images` storage bucket (design doc:
// "images move to Supabase Storage"), where the phone reads them by each exercise's `imagePath`.
// Only photos the bucket doesn't have yet are fetched and uploaded, so a re-run is quick.
//   npm run catalog:images              the local stack (npm run dev runs it; a failure only warns)
//   npm run catalog:images -- --remote  the linked cloud project (npm run deploy runs it)
// Local uploads go to the Storage API with the local stack's own secret key (from `supabase
// status`); remote ones go through `supabase storage cp --remote`, which signs in with the CLI's
// login, so no cloud key is needed on the laptop.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXERCISE_IMAGE_BUCKET, exerciseImagePath, type CatalogSourceRow } from '@swole/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = join(root, 'data/exercises/exercises.json');
/** The bucket's own limit (migration 20261215012640): a bigger file would be refused anyway. */
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Every photo the catalogue names: bucket path → where it comes from. */
export function wantedImages(rows: readonly Pick<CatalogSourceRow, 'id' | 'imageUrl'>[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) if (r.imageUrl) out.set(exerciseImagePath(r.id, r.imageUrl), r.imageUrl);
  return out;
}

/** The wanted names a listing mentions (any output shape: a name counts wherever it appears). */
export function namesIn(listing: string, wanted: Iterable<string>): Set<string> {
  const tokens = new Set(listing.split(/[\s"',/\\[\]{}:]+/));
  return new Set([...wanted].filter((n) => tokens.has(n)));
}

/** Runs `fn` over `items`, `n` at a time. */
async function pool<T>(items: readonly T[], n: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]!);
  }));
}

/** The source says the photo isn't there or isn't usable (404/410, empty, too big): re-running won't help. */
class DeadSource extends Error {}

/**
 * One photo, 30 s at most per try. Anything but a dead source (rate limits, timeouts, server or
 * network errors, a body cut off) is tried once more a second later, then counts as a failed copy,
 * which a re-run can fix.
 */
async function download(url: string): Promise<Uint8Array<ArrayBuffer>> {
  let last: Error = new Error(`${url}: not tried`);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((done) => setTimeout(done, 1000));
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if (res.status === 404 || res.status === 410) throw new DeadSource(`${url}: HTTP ${res.status}`);
        throw new Error(`HTTP ${res.status}`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new DeadSource(`${url}: ${bytes.length} bytes`);
      return bytes;
    } catch (e) {
      if (e instanceof DeadSource) throw e;
      last = new Error(`${url}: ${(e as Error).message}`);
    }
  }
  throw last;
}

const ext = (name: string) => name.slice(name.lastIndexOf('.') + 1);

interface Target {
  list: () => Promise<string>;
  upload: (name: string, bytes: Uint8Array<ArrayBuffer>) => Promise<void>;
  /** Cleans up after the run (the remote target's empty temp folder). */
  finish?: () => void;
}

/** The local stack: its Storage API, with the secret key the CLI prints for it. */
function localTarget(): Target {
  const status = spawnSync(
    process.execPath,
    [join(root, 'scripts/dev/supabase-local.mjs'), 'status', '-o', 'env', '--override-name', 'api.url=SWOLE_API_URL,auth.secret_key=SWOLE_SECRET_KEY'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const value = (k: string) => new RegExp(`^${k}="?([^"\\r\\n]+)"?`, 'm').exec(status.stdout ?? '')?.[1];
  const api = value('SWOLE_API_URL');
  const key = value('SWOLE_SECRET_KEY');
  if (status.status !== 0 || !api || !key) throw new Error('could not read the local stack (is it running? npm run db:start)');
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  return {
    // Page by page (1000 at a time), as `supabase storage ls` does.
    list: async () => {
      let all = '';
      for (let offset = 0; ; offset += 1000) {
        const res = await fetch(`${api}/storage/v1/object/list/${EXERCISE_IMAGE_BUCKET}`, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ prefix: '', limit: 1000, offset }),
        });
        if (!res.ok) throw new Error(`listing the bucket: HTTP ${res.status} ${await res.text()}`);
        const page = (await res.json()) as { name: string }[];
        all += page.map((o) => o.name).join('\n') + '\n';
        if (page.length < 1000) return all;
      }
    },
    upload: async (name, bytes) => {
      const res = await fetch(`${api}/storage/v1/object/${EXERCISE_IMAGE_BUCKET}/${encodeURIComponent(name)}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': TYPES[ext(name)]!, 'x-upsert': 'true', 'cache-control': 'max-age=31536000' },
        body: bytes,
      });
      if (!res.ok) throw new Error(`uploading ${name}: HTTP ${res.status} ${await res.text()}`);
    },
  };
}

/** Runs the Supabase CLI (the repo's pinned copy) and resolves with its output. */
function supabase(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    // Windows needs a shell to run npx, and the shell splits on spaces (a temp folder under a user
    // name with a space), so quote those arguments there.
    const win = process.platform === 'win32';
    const argv = win ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args;
    const child = spawn('npx', ['supabase', ...argv], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], shell: win });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`supabase ${args.slice(0, 2).join(' ')} exited ${code}: ${(out.trim() || err.trim()).slice(-300)}`))));
  });
}

/** The linked cloud project, through the CLI (its login, no keys). One file per call, so each lands at an exact path. */
function remoteTarget(): Target {
  // Inside the repo (git-ignored node_modules), and passed to the CLI as a relative path: it reads a
  // Windows drive letter ("C:\...") as a remote scheme and refuses the copy.
  const cache = join(root, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'swole-images-'));
  return {
    list: () => supabase(['storage', 'ls', `ss:///${EXERCISE_IMAGE_BUCKET}/`, '--remote', '--experimental']),
    upload: async (name, bytes) => {
      const file = join(dir, name);
      try {
        writeFileSync(file, bytes);
        await supabase(['storage', 'cp', relative(root, file).replaceAll('\\', '/'), `ss:///${EXERCISE_IMAGE_BUCKET}/${name}`, '--content-type', TYPES[ext(name)]!, '--cache-control', 'max-age=31536000', '--remote', '--experimental', '--yes']);
      } finally {
        try {
          unlinkSync(file);
        } catch {} // a leftover temp file must not hide the copy's own result
      }
    },
    finish: () => {
      try {
        rmdirSync(dir);
      } catch {} // only an empty temp folder: never worth failing the run
    },
  };
}

/**
 * Copies what the bucket lacks. `unavailable`: photos the source says are gone or unusable
 * (re-running won't fix those; the exercise shows no photo). `failed`: everything else that didn't
 * reach the bucket, a slow or down source included (re-running copies them).
 */
export async function mirror(
  target: Target,
  rows: readonly CatalogSourceRow[],
  log = console.log,
): Promise<{ uploaded: number; unavailable: string[]; failed: string[] }> {
  const wanted = wantedImages(rows);
  const have = namesIn(await target.list(), wanted.keys());
  const missing = [...wanted.keys()].filter((n) => !have.has(n));
  log(`Exercise photos: ${wanted.size} in the catalogue, ${have.size} already in the bucket, ${missing.length} to copy.`);
  const failed: string[] = [];
  const unavailable: string[] = [];
  const done = new Set<string>();
  let uploaded = 0;
  await pool(missing, 8, async (name) => {
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = await download(wanted.get(name)!);
    } catch (e) {
      (e instanceof DeadSource ? unavailable : failed).push(`${name}: ${(e as Error).message}`);
      return;
    }
    try {
      await target.upload(name, bytes);
      done.add(name);
      if (++uploaded % 100 === 0) log(`  ${uploaded} copied`);
    } catch (e) {
      failed.push(`${name}: ${(e as Error).message}`);
    }
  });
  // Check the bucket itself, so a run that seemed to work but put files elsewhere fails here.
  const after = namesIn(await target.list(), done);
  for (const n of done) if (!after.has(n)) failed.push(`${n}: not in the bucket after upload`);
  return { uploaded, unavailable, failed };
}

async function main() {
  const remote = process.argv.includes('--remote');
  const rows = (JSON.parse(readFileSync(SOURCE, 'utf8')) as { exercises: CatalogSourceRow[] }).exercises;
  const target = remote ? remoteTarget() : localTarget();
  const { uploaded, unavailable, failed } = await mirror(target, rows).finally(() => target.finish?.());
  if (unavailable.length) {
    console.warn(`${unavailable.length} photos are gone from their source (re-running won't bring them back); those exercises show no photo:\n  ${unavailable.slice(0, 20).join('\n  ')}`);
  }
  if (failed.length) throw new Error(`${failed.length} photos were not copied (run it again):\n  ${failed.slice(0, 20).join('\n  ')}`);
  console.log(`Exercise photos are in the bucket (${uploaded} copied now).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: Error) => {
    console.error(`Copying exercise photos failed: ${e.message}`);
    process.exit(1);
  });
}
