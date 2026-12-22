/**
 * patch-package applies `patches/<name>+<version>.patch` only to that exact version: a range in a
 * package.json lets an install pick another one and the postinstall fails. Every workspace that
 * depends on a patched package must pin the patch's version exactly.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** `name+version.patch` (a scoped name's `/` is written `+`) → { name, version }. */
export function patchTarget(file) {
  const m = /^(.+)\+([^+]+)\.patch$/.exec(file);
  if (!m) return null;
  return { name: m[1].replace('+', '/'), version: m[2] };
}

/** The dependencies (of any kind) of the given package.jsons that name a patched package by anything but its exact version. */
export function unpinned(patchFiles, manifests) {
  const out = [];
  for (const f of patchFiles) {
    const t = patchTarget(f);
    if (!t) continue;
    for (const [where, pkg] of manifests)
      for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
        const want = pkg[kind]?.[t.name];
        if (want !== undefined && want !== t.version) out.push({ where, name: t.name, want, patch: t.version });
      }
  }
  return out;
}

export function repoManifests(root) {
  const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
  const out = [['package.json', read('package.json')]];
  for (const dir of ['apps', 'packages'])
    for (const d of readdirSync(join(root, dir), { withFileTypes: true }))
      if (d.isDirectory()) {
        try {
          out.push([`${dir}/${d.name}/package.json`, read(`${dir}/${d.name}/package.json`)]);
        } catch {}
      }
  return out;
}
