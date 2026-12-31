// The profile end to end on the harness Postgres: GET /me from the profile rows and the latest
// weigh-in, username availability, and the profile commands the app pushes (username once and
// unique, a taken one refused by name, the server-only set_username as a numbered mutation of the
// app's sync client and pulled back, validation, onboarding needs every step and a first weigh-in, a
// replaced picture's old file queued for removal). Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { APP_ACTOR_NAME, SYNC_PROTOCOL, commandByName, meResponseSchema, syncPullResponseSchema } from '@swole/shared';
import { buildApp } from '../app.js';
import { runMutation } from '../commands/runner.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { SUPABASE_URL, startKit, type Kit } from '../db/test-kit.js';
import { drain } from '../jobs/worker.js';
import { pgSocialStore } from '../social/store.js';
import { pgProfileStore } from './store.js';

const USER = u(1);
const OTHER = u(2);
const NEWCOMER = u(3);
const NEWCOMER_CLIENT = u(0xc3);
const NEWCOMER_DEVICE = u(0xd3);
const CLIENT = u(0xc1);
const DEVICE = u(0xd1);

describe('profile', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let newcomerToken: string;
  let n = 0;
  const me = async () => meResponseSchema.parse((await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}` } })).json());
  const push = (command: string, input: unknown) =>
    runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, { id: ++n, changeId: randomUUID(), command, input, issuedAt: new Date().toISOString() }, 0, { commands: commandByName });

  before(async () => {
    kit = await startKit([USER, OTHER, NEWCOMER]);
    kit.pg.sql(`update auth.users set raw_user_meta_data = '{"full_name":"From Google","avatar_url":"https://g/pic.jpg"}' where id = '${USER}';
      set swole.purging = 'on'; update app.profiles set display_name = 'From Google', provider_avatar_url = 'https://g/pic.jpg' where owner_id = '${USER}';
      update app.profiles set username = 'taken' where owner_id = '${OTHER}'; reset swole.purging;
      insert into app.devices (owner_id, id, platform, app_version) values ('${USER}', '${DEVICE}', 'android', '1.0');
      insert into sync.clients (id, owner_id, device_id, protocol) values ('${CLIENT}', '${USER}', '${DEVICE}', 1);`);
    token = await kit.token(USER);
    newcomerToken = await kit.token(NEWCOMER);
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, profiles: pgProfileStore(() => kit.db, SUPABASE_URL) });
  });
  after(async () => {
    await app?.close();
    await kit?.stop();
  });

  test('GET /me: a new user is not onboarded, and the sign-in picture is the fallback', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/me' })).statusCode, 401);
    const m = await me();
    assert.equal(m.id, USER);
    assert.equal(m.profile.onboardedAt, null);
    assert.equal(m.profile.avatarUrl, 'https://g/pic.jpg');
    assert.equal(m.profile.bodyMassKg, null);
    assert.deepEqual(m.profile.units, { system: 'metric', custom: {} });
  });

  test('a username is normalized, unique across accounts and set once', async () => {
    const get = (name: string) => app.inject({ method: 'GET', url: `/usernames/${name}`, headers: { authorization: `Bearer ${token}` } });
    assert.deepEqual((await get('Taken')).json(), { username: 'taken', available: false, reason: 'taken' });
    assert.equal((await get('1bad')).json().reason, 'invalid');
    const taken = await push('set_username', { username: 'taken' });
    assert.equal(taken.status, 'rejected');
    assert.equal(taken.error?.error, 'conflict');
    assert.deepEqual(taken.error?.detail.path, ['username'], 'the refusal names the field');
    assert.equal(taken.error?.detail.reason, 'taken', 'and says the name is taken, so the screen can say so');
    assert.equal((await push('set_username', { username: ' Iron_Mike ' })).status, 'committed');
    assert.equal((await me()).profile.username, 'iron_mike');
    assert.equal((await push('set_username', { username: 'iron_mike' })).status, 'committed', 'the same name again is a retry');
    const locked = await push('set_username', { username: 'someone_else' });
    assert.equal(locked.error?.error, 'conflict');
    assert.equal(locked.error?.detail.reason, 'username_locked');
  });

  test('the app sets its username as a mutation of its sync client: pushed in order, once, and pulled back from the change log', async () => {
    const http = (method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, headers: { authorization: `Bearer ${newcomerToken}` }, ...(payload ? { payload } : {}) });
    const reg = await http('POST', '/v1/sync/register', { clientId: NEWCOMER_CLIENT, deviceId: NEWCOMER_DEVICE, platform: 'android', appVersion: '1.0.0', protocol: SYNC_PROTOCOL });
    assert.equal(reg.statusCode, 200, reg.body);
    // Not a command call: /v1/commands takes the app's reads only, since an app change set is a client's numbered mutation.
    const direct = await http('POST', '/v1/commands/set_username', { username: 'second_try' });
    assert.equal(direct.statusCode, 403);
    const m = { id: 1, changeId: randomUUID(), command: 'set_username', input: { username: 'Second_Try' }, issuedAt: new Date().toISOString() };
    const push1 = await http('POST', '/v1/sync/push', { clientId: NEWCOMER_CLIENT, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations: [m] });
    assert.equal(push1.statusCode, 200, push1.body);
    assert.equal(push1.json().results[0].status, 'committed');
    const again = await http('POST', '/v1/sync/push', { clientId: NEWCOMER_CLIENT, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations: [m] });
    assert.equal(again.json().results[0].status, 'duplicate', 'a retry of the same mutation writes nothing twice');
    assert.equal(kit.pg.sql(`select count(*) || ' ' || min(client_mutation_id) from sync.change_sets where owner_id = '${NEWCOMER}' and command = 'set_username';`), '1 1');
    const pulled = syncPullResponseSchema.parse((await http('GET', `/v1/sync/pull?clientId=${NEWCOMER_CLIENT}&cursor=0`)).json());
    assert.ok('rows' in pulled);
    const row = pulled.rows.find((r) => r.tbl === 'profiles');
    assert.equal(row?.row?.username, 'second_try');
    assert.deepEqual(row?.by, { kind: 'app', name: APP_ACTOR_NAME, clientId: NEWCOMER_CLIENT });
    assert.equal(pulled.lastMutationId, 1);
  });

  test('profile changes are checked: unknown fields, bad ranges and foreign picture paths are refused', async () => {
    for (const bad of [{ email: 'x@y.z' }, { sex: 'other' }, { birthDate: '2020-01-01' }, { avatarPath: 'someone/x.jpg' }]) {
      const r = await push('update_profile', bad);
      assert.equal(r.status, 'rejected', JSON.stringify(bad));
      assert.equal(r.error?.error, 'invalid');
    }
  });

  test('onboarding needs every step, a first weight and a height, then is stamped once', async () => {
    const last = { birthDate: '1995-04-02', sex: 'male', measurements: [{ kind: 'weight', value: 80 }, { kind: 'height', value: 1.8 }], at: '2026-12-19T08:00:00+05:30' };
    assert.equal((await push('update_profile', { displayName: '  Mike   T ' })).status, 'committed');
    const early = await push('complete_onboarding', { ...last, measurements: [last.measurements[0]] });
    assert.equal(early.error?.detail.reason, 'profile_incomplete');
    assert.deepEqual(early.error?.detail.missing, ['height']);
    assert.equal((await push('complete_onboarding', last)).status, 'committed');
    const m = await me();
    assert.ok(m.profile.onboardedAt);
    assert.deepEqual([m.profile.bodyMassKg, m.profile.statureM], [80, 1.8]);
    assert.equal(m.profile.displayName, 'Mike T');
    assert.equal((await push('complete_onboarding', last)).status, 'committed');
    assert.equal((await me()).profile.onboardedAt, m.profile.onboardedAt);
  });

  test("replacing the picture queues the old file's removal", async () => {
    assert.equal((await push('update_profile', { avatarPath: `${USER}/old.jpg` })).status, 'committed');
    assert.equal((await push('update_profile', { avatarPath: `${USER}/new.jpg` })).status, 'committed');
    assert.equal((await me()).profile.avatarUrl, `${SUPABASE_URL}/storage/v1/object/public/avatars/${USER}/new.jpg`);
    assert.equal(kit.pg.sql(`select payload ->> 'path' from private.jobs where kind = 'delete_storage' and owner_id = '${USER}';`), `${USER}/old.jpg`);
    // The jobs worker removes it, and a job that fails is kept with its error and tried again later.
    const removed: string[] = [];
    let fail = true;
    const storage = async (bucket: string, t: { path: string } | { prefix: string }) => {
      if (fail) throw new Error('storage down');
      removed.push(`${bucket}:${'path' in t ? t.path : t.prefix}`);
    };
    const deps = { db: () => kit.db, social: pgSocialStore(() => kit.db, (p: string) => p), push: async () => ({ deadTokens: [] }), receipts: async () => ({ waiting: [], deadTokens: [] }), storage, log: app.log };
    await drain(deps);
    assert.equal(kit.pg.sql(`select last_error || ' ' || (done_at is null) from private.jobs where kind = 'delete_storage';`), 'storage down true');
    kit.pg.sql(`update private.jobs set run_after = now() where kind = 'delete_storage';`);
    fail = false;
    await drain(deps);
    assert.deepEqual(removed, [`avatars:${USER}/old.jpg`]);
    assert.equal(kit.pg.sql(`select done_at is not null from private.jobs where kind = 'delete_storage';`), 't');
  });
});
