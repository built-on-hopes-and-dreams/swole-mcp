// Every screen the code opens by name exists: a screen that is deleted or renamed leaves no button that leads
// nowhere (typed routes are only made by a running bundler, so the typecheck can't tell).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '../src');
const files = readdirSync(SRC, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
const routes = files
  .filter((f) => f.startsWith('app/') && !/_layout|\+/.test(f))
  .map((f) => '/' + f.slice(4).replace(/\.tsx?$/, '').split('/').filter((p) => !/^\(.*\)$/.test(p) && p !== 'index').join('/'));
const known = (path) => routes.some((r) => new RegExp(`^${r.replace(/\[\.\.\.[^\]]+\]/g, '.+').replace(/\[[^\]]+\]/g, '[^/]+')}$`).test(path));

test('every screen opened by name exists', () => {
  const opened = files.flatMap((f) =>
    [...readFileSync(join(SRC, f), 'utf8').matchAll(/(?:router\.(?:push|replace|navigate|dismissTo)\(|pathname: |href=\{?)['"`](\/[^'"`?]*)/g)].map((m) => ({ f, path: m[1].replace(/\$\{[^}]+\}/g, 'x').replace(/\/\([^)]+\)/g, '') || '/' })),
  );
  assert.ok(opened.length > 60, String(opened.length));
  assert.deepEqual(opened.filter((o) => !known(o.path)), []);
});
