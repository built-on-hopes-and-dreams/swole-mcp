import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { test } from 'node:test';
import { BASELINE_VERSION, OLD_POLICIES, OLD_VERSIONS, apiDatabaseUrl, checkResult, dropOldSql, isReplaced, oneRow, scramVerifier } from '../deploy/cutover.mjs';

test('the drop is one statement, drops each old policy, the old trigger and a left-over swole_api, and never empties auth', () => {
  const sql = dropOldSql();
  assert.ok(sql.startsWith('do $$') && sql.endsWith('end $$;') && sql.split('$$').length === 3);
  for (const [table, name] of OLD_POLICIES) assert.ok(sql.includes(`drop policy if exists "${name}" on ${table};`), name);
  assert.ok(sql.includes('drop routine if exists %s cascade'), "the old sign-up trigger goes with its function");
  assert.ok(!sql.includes('drop trigger'), 'our login does not own auth.users');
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

test("a database whose history is only the baseline is never dropped again; the old one's, a mix or an empty one is moved", () => {
  assert.equal(isReplaced([BASELINE_VERSION]), true);
  for (const v of [OLD_VERSIONS, [...OLD_VERSIONS, BASELINE_VERSION], [], null]) assert.equal(isReplaced(v), false);
});

test("the CLI's query output is read in both its shapes, and anything but one row stops the run", () => {
  assert.deepEqual(oneRow('[{"a":1}]'), { a: 1 });
  assert.deepEqual(oneRow('{"boundary":"x","rows":[{"a":1}]}'), { a: 1 });
  for (const bad of ['{"boundary":"x","rows":[]}', '[]', '{"message":"no"}', '[{},{}]']) assert.throws(() => oneRow(bad));
});
