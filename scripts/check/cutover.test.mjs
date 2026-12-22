import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OLD_STORAGE_POLICIES, apiDatabaseUrl, preResetSql } from '../deploy/cutover.mjs';

test('the pre-reset SQL drops each old storage policy and the old auth trigger, only if they exist', () => {
  const sql = preResetSql();
  for (const p of OLD_STORAGE_POLICIES) assert.ok(sql.includes(`drop policy if exists "${p}" on storage.objects;`), p);
  assert.ok(sql.includes('drop trigger if exists on_auth_user_created on auth.users;'));
  assert.equal(sql.split('\n').length, OLD_STORAGE_POLICIES.length + 1);
});

test("the API's DATABASE_URL is swole_api on the transaction pooler", () => {
  const url = apiDatabaseUrl('postgresql://postgres.abcd@aws-0-ap-south-1.pooler.supabase.com:5432/postgres\n', 'abcd', 'p_w-1');
  assert.equal(url, 'postgresql://swole_api.abcd:p_w-1@aws-0-ap-south-1.pooler.supabase.com:6543/postgres');
});
