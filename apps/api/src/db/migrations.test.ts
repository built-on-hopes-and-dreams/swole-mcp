import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Supabase no longer grants new tables to the API roles (supabase.com/changelog/45329), so a table
// without an explicit grant works locally only if someone fixes it by hand. Guard it here.
const dir = join(import.meta.dirname, '../../../../supabase/migrations');
const sql = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(dir, f), 'utf8').replace(/--.*$/gm, ''))
  .join('\n')
  .toLowerCase();

const tables = [...sql.matchAll(/create table (?:if not exists )?(public\.)?([a-z_][a-z0-9_]*)/g)].map((m) => m[2]);

test('migrations create at least one table', () => {
  assert.ok(tables.length > 0);
});

for (const t of tables) {
  test(`public.${t}: RLS enabled`, () => {
    assert.match(sql, new RegExp(`alter table (public\\.)?${t} enable row level security`));
  });
  test(`public.${t}: granted to authenticated and service_role`, () => {
    for (const role of ['authenticated', 'service_role']) {
      const granted = new RegExp(`grant [a-z, ]+ on (table )?(public\\.)?${t} to [a-z_, ]*\\b${role}\\b`).test(sql);
      assert.ok(granted, `no grant on public.${t} to ${role}`);
    }
  });
}

test('no migration file is empty', () => {
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
    if (f === '20261213100136_grant_profiles.sql') continue; // already applied empty; superseded by 20261213120000
    assert.ok(readFileSync(join(dir, f), 'utf8').trim().length > 0, `${f} is empty`);
  }
});
