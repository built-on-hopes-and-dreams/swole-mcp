// The jobs worker on the harness Postgres: a push is sent by its job, which waits for the delivery and
// is retried with backoff when it fails (nothing marked pushed until a send succeeds), and a job that
// fails its last allowed attempt is kept as dead and never claimed again. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { startKit, type Kit } from '../db/test-kit.js';
import type { PushMessage } from '../social/push.js';
import { RECEIPTS_AFTER_S } from '../social/push.js';
import { pgSocialStore } from '../social/store.js';
import { drain } from './worker.js';

const A = u(0xb1);
const B = u(0xb2);

describe('the jobs worker (review 1, finding 5)', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  const sent: PushMessage[] = [];
  let down = false;
  // Sessions holding a transaction open while the send runs (the push is an HTTP call that may take seconds).
  const openTransactions: number[] = [];
  const push = async (messages: PushMessage[]) => {
    openTransactions.push(Number(kit.pg.sql(`select count(*) from pg_stat_activity where state like 'idle in transaction%' and pid <> pg_backend_pid();`)));
    if (down) throw new Error('Expo push failed: 503');
    sent.push(...messages);
    return { deadTokens: [], tickets: messages.map((_, i) => `ticket-${i}`) };
  };
  const asked: string[][] = [];
  let waiting: string[] = [];
  const receipts = async (tickets: readonly string[]) => (asked.push([...tickets]), waiting);
  const jobs = () => drain({ db: () => kit.db, social: pgSocialStore(() => kit.db, (p) => p), push, receipts, storage: async () => {}, log: app.log });
  const job = (kind: string) =>
    kit.pg.json<{ attempts: number; done: boolean; dead: boolean; error: string | null } | null>(
      `select row_to_json(x) from (select attempts, done_at is not null as done, dead_at is not null as dead, last_error as error from private.jobs where kind = '${kind}' order by attempts desc limit 1) x;`,
    );

  before(async () => {
    kit = await startKit([A, B]);
    kit.pg.sql(`set swole.purging = 'on';
      update app.profiles set username = case owner_id when '${A}' then 'anna' else 'bert' end, display_name = 'x', birth_date = '1990-05-01', sex = 'unspecified', onboarded_at = now()
        where owner_id in ('${A}', '${B}');
      insert into app.devices (owner_id, id, platform, app_version, push_token) values ('${B}', '${u(0xbd)}', 'android', '1.0', 'ExponentPushToken[bert]');
      reset swole.purging;`);
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, push, social: pgSocialStore(() => kit.db, (p) => p) });
  });
  after(async () => {
    await app?.close();
    await kit?.stop();
  });

  test('a push is a job: a failed send is retried later and nothing is marked pushed until one succeeds', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/social/requests', headers: { authorization: `Bearer ${await kit.token(A)}` }, payload: { username: 'bert' } });
    assert.equal(res.json().result, 'sent');
    assert.equal(sent.length, 0, 'the route only queues the push');
    down = true;
    assert.equal(await jobs(), 1);
    assert.deepEqual(job('push'), { attempts: 1, done: false, dead: false, error: 'Expo push failed: 503' });
    assert.equal(kit.pg.sql(`select push_due from app.notifications where recipient_id = '${B}';`), 't');
    assert.equal(await jobs(), 0, 'not due again before its backoff');
    down = false;
    kit.pg.sql(`update private.jobs set run_after = now() where kind = 'push';`);
    assert.equal(await jobs(), 1);
    assert.deepEqual(job('push'), { attempts: 2, done: true, dead: false, error: null });
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.to, 'ExponentPushToken[bert]');
    assert.equal(kit.pg.sql(`select push_due from app.notifications where recipient_id = '${B}';`), 'f', 'marked once sent');
    assert.deepEqual(openTransactions, [0, 0], 'no database transaction waits on the send');
  });

  test('what Expo took is asked after: again, a few times, for what has no answer yet, and never as a failure; no token is kept', async () => {
    const open = `payload ? 'tickets' and done_at is null`;
    const due = () => kit.pg.sql(`update private.jobs set run_after = now() where ${open};`);
    assert.equal(await jobs(), 0, 'not at once: Google has not answered yet');
    waiting = ['ticket-0'];
    for (let look = 0; look < RECEIPTS_AFTER_S.length; look++) {
      assert.equal(kit.pg.sql(`select payload::text from private.jobs where ${open};`), `{"look": ${look}, "tickets": ["ticket-0"]}`);
      due();
      assert.equal(await jobs(), 1);
    }
    assert.equal(asked.length, RECEIPTS_AFTER_S.length);
    assert.equal(kit.pg.sql(`select count(*) from private.jobs where ${open} or (payload ? 'tickets' and last_error is not null);`), '0', 'left alone after the last look');
  });

  test('a job that fails its last allowed attempt is dead: kept with its error, never claimed again', async () => {
    kit.pg.sql(`insert into private.jobs (owner_id, kind, payload, attempts) values ('${A}', 'delete_storage', '{"bucket":"avatars","prefix":"x/"}', 11);`);
    const failing = () => drain({ db: () => kit.db, social: pgSocialStore(() => kit.db, (p) => p), push, receipts, storage: async () => { throw new Error('storage down'); }, log: app.log });
    assert.equal(await failing(), 1);
    assert.deepEqual(job('delete_storage'), { attempts: 12, done: false, dead: true, error: 'storage down' });
    kit.pg.sql(`update private.jobs set run_after = now() where kind = 'delete_storage';`);
    assert.equal(await failing(), 0);
  });
});
