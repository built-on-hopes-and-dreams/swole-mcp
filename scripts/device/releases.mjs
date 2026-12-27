/**
 * Stands in for Expo's update server and this repo's Releases page on the machine that runs the emulator, so updates are
 * tried without either (ADR 0085). Serves what `expo export` made, in the Expo Updates protocol
 * (https://docs.expo.dev/technical-specs/expo-updates-1/), and a `latest.json`; `offer` says what is out now.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const PORT = 4000;
const AT = `http://127.0.0.1:${PORT}`;
const { expo } = JSON.parse(readFileSync('apps/mobile/app.json', 'utf8'));

/** One published update: the manifest for an export's folder. The runtime version is the asking app's own. */
export function updateOf(dir) {
  const { bundle, assets } = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8')).fileMetadata.android;
  const asset = (path, ext, contentType) => {
    const file = readFileSync(join(dir, path));
    return { hash: createHash('sha256').update(file).digest('base64url'), key: createHash('md5').update(file).digest('hex'), contentType, ...(ext ? { fileExtension: `.${ext}` } : {}), url: `${AT}/files/${encodeURIComponent(dir)}/${path}` };
  };
  return {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    launchAsset: asset(bundle, null, 'application/javascript'),
    assets: assets.map((a) => asset(a.path, a.ext, 'application/octet-stream')),
    metadata: {},
    extra: { expoClient: expo },
  };
}

/** Starts it. `offer({ update, release })`: what the next app that asks is told; null for nothing. */
export async function releases() {
  const out = { update: null, release: null };
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, AT);
    if (pathname === '/manifest') {
      const headers = { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' };
      if (!out.update) return res.writeHead(204, headers).end();
      return res.writeHead(200, { ...headers, 'content-type': 'application/expo+json' }).end(JSON.stringify({ ...out.update, runtimeVersion: req.headers['expo-runtime-version'] }));
    }
    if (pathname === '/latest.json') return out.release ? res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out.release)) : res.writeHead(404).end();
    // An export's folder and a path in it, or one file.
    const [, folder, path = ''] = pathname.match(/^\/files\/([^/]+)(?:\/(.+))?$/) ?? [];
    const file = folder ? join(decodeURIComponent(folder), path) : null;
    if (!file || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(file).size });
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  return { offer: (next) => Object.assign(out, next), url: (file) => `${AT}/files/${encodeURIComponent(file)}`, stop: () => server.close() };
}
