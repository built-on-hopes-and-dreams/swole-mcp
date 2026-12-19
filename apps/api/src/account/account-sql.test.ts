// Account deletion end to end on the harness Postgres (build spec §11): the typed confirmation, every
// row gone with no change-log image, the storage folders queued and removed, the sign-in deleted,
// a repeat after a failed sign-in deletion, and the other devices' 401 `account_deleted` from sync.
// Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_DELETED, OWNED_TABLES, SYNC_PROTOCOL, commandByName } from '@swole/shared';
import { buildApp } from '../app.js';
import { runMutation } from '../commands/runner.js';
import { PG_BIN } from '../db/pg-harness.js';
import { cs, ownExercise, u, weighIn, workout } from '../db/sql-fixtures.js';
import { SUPABASE_URL, startKit, type Kit } from '../db/test-kit.js';
import { drain } from '../jobs/worker.js';
import { pgProfileStore } from '../profile/store.js';
import { pgSocialStore } from '../social/store.js';

const USER = u(0xa1);
const NONAME = u(0xa2);
const OTHER = u(0xa3);
const CLIENT = u(0xac1);
const DEVICE = u(0xad1);
const TAGGED = u(0xa20);

describe('account deletion', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  const deleted: string[] = [];
  let failAuth = false;
  const as = async (user: string) => ({ authorization: `Bearer ${await kit.token(user)}` });
  const del = async (user: string, confirm: string) => app.inject({ method: 'POST', url: '/v1/account/delete', headers: await as(user), payload: { confirm } });
  const count = (sql: string) => Number(kit.pg.sql(`select count(*) from (${sql}) _c;`));

  before(async () => {
    kit = await startKit([USER, NONAME, OTHER]);
    kit.pg.sql(`set swole.purging = 'on'; update app.profiles set username = 'lifter' where owner_id = '${USER}'; reset swole.purging;
      insert into app.devices (owner_id, id, platform, app_version) values ('${USER}', '${DEVICE}', 'android', '1.0');
      insert into sync.clients (id, owner_id, device_id, protocol) values ('${CLIENT}', '${USER}', '${DEVICE}', 1);`);
    kit.pg.sql(`set swole.purging = 'on'; ${weighIn(USER, u(0xa10))} ${weighIn(OTHER, u(0xa11))} reset swole.purging;`);
    const accounts = {
      async deleteUser(id: string) {
        if (failAuth) throw new Error('auth down');
        deleted.push(id);
      },
    };
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, profiles: pgProfileStore(() => kit.db, SUPABASE_URL), accounts });
  });
  after(async () => {
    await app?.close();
    await kit?.stop();
  });

  test('the user confirms by typing their username; anything else deletes nothing', async () => {
    const r = await del(USER, 'someone');
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().code, 'confirm_mismatch');
    assert.equal(count(`select 1 from app.accounts where id = '${USER}'`), 1);
    assert.deepEqual(deleted, []);
  });

  test('deleting removes every row of the account, queues its storage folders and deletes the sign-in', async () => {
    // A workout through the runner, so the account has change-log rows too.
    const pushed = await runMutation(
      kit.db,
      USER,
      { id: CLIENT, deviceId: DEVICE },
      { id: 1, changeId: randomUUID(), command: 'start_workout', input: { name: 'Push' }, issuedAt: new Date().toISOString() },
      0,
      { commands: commandByName },
    );
    assert.equal(pushed.status, 'committed');
    // Another person tagged this account in a workout: their synced tag row names it.
    kit.pg.api({ owner: OTHER, kind: 'app', changeSet: cs() }, `${ownExercise(OTHER, u(0xae1))} ${workout(OTHER, { w: TAGGED, we: u(0xa21), s: u(0xa22), exercise: u(0xae1) })}
      insert into app.workout_companions (owner_id, workout_id, companion_id) values ('${OTHER}', '${TAGGED}', '${USER}');`);
    failAuth = true;
    // The sign-in can't be deleted: the call fails after the rows are gone, and a repeat finishes it.
    assert.equal((await del(USER, 'Lifter')).statusCode, 500);
    for (const t of OWNED_TABLES) assert.equal(count(`select 1 from app.${t.name} where owner_id = '${USER}'`), 0, t.name);
    for (const t of ['sync.state', 'sync.change_sets', 'sync.change_rows', 'sync.clients']) assert.equal(count(`select 1 from ${t} where owner_id = '${USER}'`), 0, t);
    assert.equal(count(`select 1 from app.accounts where id = '${USER}'`), 0);
    failAuth = false;
    const again = await del(USER, 'anything');
    assert.equal(again.statusCode, 200);
    assert.deepEqual(again.json(), { deleted: true });
    assert.deepEqual(deleted, [USER]);
    // Another account keeps its rows; its tag of the deleted account went in a change set of its own,
    // logged and bumping the workout, so its phones pull the removal (review 1, finding 3).
    assert.equal(count(`select 1 from app.weigh_ins where owner_id = '${OTHER}'`), 1);
    assert.equal(count(`select 1 from app.workout_companions where owner_id = '${OTHER}'`), 0);
    const removal = kit.pg.json<{ seq: number; actor: string; rows: string[] }>(`select json_build_object('seq', s.seq, 'actor', s.actor_kind,
        'rows', (select json_agg(r.tbl || ' ' || r.op order by r.ord) from sync.change_rows r where r.owner_id = s.owner_id and r.change_set_id = s.id))
      from sync.change_sets s where s.owner_id = '${OTHER}' and s.command = 'remove_deleted_companion';`);
    assert.equal(removal.actor, 'system');
    assert.deepEqual(removal.rows.sort(), ['workout_companions d', 'workouts u']);
    assert.equal(kit.pg.sql(`select version from app.workouts where owner_id = '${OTHER}' and id = '${TAGGED}';`), String(removal.seq));
    // The jobs worker empties the account's folders.
    const removed: string[] = [];
    const storage = async (bucket: string, t: { path: string } | { prefix: string }) => void removed.push(`${bucket}:${'path' in t ? t.path : t.prefix}`);
    await drain({ db: () => kit.db, social: pgSocialStore(() => kit.db, (p: string) => p), push: async () => ({ deadTokens: [] }), storage, log: app.log });
    assert.ok(removed.includes(`avatars:${USER}/`) && removed.includes(`body-photos:${USER}/`), removed.join(', '));
  });

  test("the account's other devices get 401 account_deleted from sync, so they sign out and forget its data", async () => {
    const h = await as(USER);
    const pull = await app.inject({ method: 'GET', url: `/v1/sync/pull?clientId=${CLIENT}&cursor=0`, headers: h });
    assert.equal(pull.statusCode, 401);
    assert.equal(pull.json().code, ACCOUNT_DELETED);
    const register = await app.inject({
      method: 'POST',
      url: '/v1/sync/register',
      headers: h,
      payload: { protocol: SYNC_PROTOCOL, clientId: CLIENT, deviceId: DEVICE, platform: 'android', name: 'Pixel', appVersion: '1.0' },
    });
    assert.equal(register.statusCode, 401);
    assert.equal(register.json().code, ACCOUNT_DELETED);
    const snap = await app.inject({ method: 'GET', url: '/v1/sync/snapshot', headers: h });
    assert.equal(snap.json().code, ACCOUNT_DELETED);
  });

  test('without a username the confirmation is the word "delete"', async () => {
    assert.equal((await del(NONAME, 'nope')).statusCode, 400);
    assert.equal((await del(NONAME, 'DELETE')).statusCode, 200);
    assert.equal(count(`select 1 from app.accounts where id = '${NONAME}'`), 0);
  });
});
