import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { test } from 'node:test';
import { BASELINE_VERSION, OLD_POLICIES, apiDatabaseUrl, checkResult, dropOldSql, scramVerifier } from '../deploy/cutover.mjs';

test('the drop runs in one transaction, drops each old policy, the old trigger and a left-over swole_api, and never empties auth', () => {
  const sql = dropOldSql();
  assert.ok(sql.startsWith('begin;') && sql.trimEnd().endsWith('commit;'));
  for (const [table, name] of OLD_POLICIES) assert.ok(sql.includes(`drop policy if exists "${name}" on ${table};`), name);
  assert.ok(sql.includes('drop trigger if exists on_auth_user_created on auth.users;'));
  assert.ok(sql.includes("rolname = 'swole_api'"));
  assert.ok(!sql.toLowerCase().includes('truncate'));
});

test("the API's DATABASE_URL is swole_api on the transaction pooler", () => {
  const url = apiDatabaseUrl('postgresql://postgres.abcd@aws-0-ap-south-1.pooler.supabase.com:5432/postgres\n', 'abcd', 'p_w-1');
  assert.equal(url, 'postgresql://swole_api.abcd:p_w-1@aws-0-ap-south-1.pooler.supabase.com:6543/postgres');
});

test("the SCRAM verifier follows PostgreSQL's format", () => {
  const salt = Buffer.alloc(16, 7);
  const v = scramVerifier('secret', salt);
  const salted = pbkdf2Sync('secret', salt, 4096, 32, 'sha256');
  const stored = createHash('sha256').update(createHmac('sha256', salted).update('Client Key').digest()).digest('base64');
  const server = createHmac('sha256', salted).update('Server Key').digest('base64');
  assert.equal(v, `SCRAM-SHA-256$4096:${salt.toString('base64')}$${stored}:${server}`);
});

test('the check needs only the baseline in the history and an app account for every sign-in account', () => {
  assert.deepEqual(checkResult(JSON.stringify([{ versions: [BASELINE_VERSION], users: 3, accounts: 3 }])), { users: 3, accounts: 3 });
  assert.throws(() => checkResult(JSON.stringify([{ versions: ['20261212171057', BASELINE_VERSION], users: 1, accounts: 1 }])));
  assert.throws(() => checkResult(JSON.stringify([{ versions: [BASELINE_VERSION], users: 2, accounts: 1 }])));
});
