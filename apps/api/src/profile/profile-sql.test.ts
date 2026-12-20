// The profile end to end on the harness Postgres: GET /me from the profile rows and the latest
// weigh-in, username availability, and the profile commands the app pushes (username once and
// unique, validation, onboarding needs every step and a first weigh-in, a replaced picture's old
// file queued for removal). Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { commandByName, meResponseSchema } from '@swole/shared';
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
const CLIENT = u(0xc1);
const DEVICE = u(0xd1);

describe('profile', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let n = 0;
  const me = async () => meResponseSchema.parse((await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}` } })).json());
  const push = (command: string, input: unknown) =>
    runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, { id: ++n, changeId: randomUUID(), command, input, issuedAt: new Date().toISOString() }, 0, { commands: commandByName });

  before(async () => {
    kit = await startKit([USER, OTHER]);
    kit.pg.sql(`update auth.users set raw_user_meta_data = '{"full_name":"From Google","avatar_url":"https://g/pic.jpg"}' where id = '${USER}';
      set swole.purging = 'on'; update app.profiles set display_name = 'From Google', provider_avatar_url = 'https://g/pic.jpg' where owner_id = '${USER}';
      update app.profiles set username = 'taken' where owner_id = '${OTHER}'; reset swole.purging;
      insert into app.devices (owner_id, id, platform, app_version) values ('${USER}', '${DEVICE}', 'android', '1.0');
      insert into sync.clients (id, owner_id, device_id, protocol) values ('${CLIENT}', '${USER}', '${DEVICE}', 1);`);
    token = await kit.token(USER);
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
    assert.equal((await push('set_username', { username: ' Iron_Mike ' })).status, 'committed');
    assert.equal((await me()).profile.username, 'iron_mike');
    assert.equal((await push('set_username', { username: 'iron_mike' })).status, 'committed', 'the same name again is a retry');
    const locked = await push('set_username', { username: 'someone_else' });
    assert.equal(locked.error?.error, 'conflict');
    assert.equal(locked.error?.detail.reason, 'username_locked');
  });

  test('profile changes are checked: unknown fields, bad ranges and foreign picture paths are refused', async () => {
    for (const bad of [{ email: 'x@y.z' }, { statureM: 9 }, { birthDate: '2020-01-01' }, { avatarPath: 'someone/x.jpg' }]) {
      const r = await push('update_profile', bad);
      assert.equal(r.status, 'rejected', JSON.stringify(bad));
      assert.equal(r.error?.error, 'invalid');
    }
  });

  test('onboarding needs every step and a first weigh-in, then is stamped once', async () => {
    const early = await push('complete_onboarding', {});
    assert.equal(early.error?.detail.reason, 'profile_incomplete');
    assert.equal((await push('update_profile', { displayName: '  Mike   T ', birthDate: '1995-04-02', sex: 'male', statureM: 1.8 })).status, 'committed');
    const noWeight = await push('complete_onboarding', {});
    assert.deepEqual(noWeight.error?.detail.missing, ['weighIn']);
    assert.equal((await push('log_weight', { massKg: 80, at: '2026-12-19T08:00:00+05:30' })).status, 'committed');
    assert.equal((await push('complete_onboarding', {})).status, 'committed');
    const m = await me();
    assert.ok(m.profile.onboardedAt);
    assert.equal(m.profile.bodyMassKg, 80);
    assert.equal(m.profile.displayName, 'Mike T');
    assert.equal((await push('complete_onboarding', {})).status, 'committed');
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
    const deps = { db: () => kit.db, social: pgSocialStore(() => kit.db, (p: string) => p), push: async () => ({ deadTokens: [] }), storage, log: app.log };
    await drain(deps);
    assert.equal(kit.pg.sql(`select last_error || ' ' || (done_at is null) from private.jobs where kind = 'delete_storage';`), 'storage down true');
    kit.pg.sql(`update private.jobs set run_after = now() where kind = 'delete_storage';`);
    fail = false;
    await drain(deps);
    assert.deepEqual(removed, [`avatars:${USER}/old.jpg`]);
    assert.equal(kit.pg.sql(`select done_at is not null from private.jobs where kind = 'delete_storage';`), 't');
  });
});
