// Who the import is open to, asked of every door of the API (ADR 0117), and accounts as the live SwoleGPT exports them
// brought over whole, once more, and taken back, on the harness Postgres. Skips without Postgres binaries.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { PROTOCOL_HEADER, SWOLEGPT_CLOSED, SYNC_PROTOCOL, swoleGptAccessSchema, swoleGptViewSchema, type SwoleGptReview } from '@swole/shared';
import { buildApp } from '../app.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { SUPABASE_URL, startKit, type Kit } from '../db/test-kit.js';
import { pgProfileStore } from '../profile/store.js';
import type { Allowed } from './allowed.js';
import type { OldAccount } from './input.js';
import { liveAccount } from './sample-account.js';
import { swoleGptSource, type Source } from './source.js';
import { standIn } from './stand-in.js';

const [SMALL, LARGE, OTHER] = [u(0xc1), u(0xc2), u(0xc3)] as const;
const NOW = Date.now();
const DOORS = [['GET', ''], ['POST', '/start'], ['POST', '/finish'], ['PUT', '/meals'], ['GET', '/changes?rule=draft'], ['POST', '/save'], ['POST', '/undo'], ['DELETE', '']] as const;
const settled = (r: SwoleGptReview) => ({ review: r.id, overlaps: Object.fromEntries(r.overlaps.map((o) => [o.id, 'both'])), foodDays: {}, offers: [], countAll: r.countsAll });

describe('who the SwoleGPT import is open to', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let old: Server;
  let source: Source;
  let account: OldAccount;
  let app: ReturnType<typeof buildApp>;

  /** The server started again with another list, as a changed setting does. */
  const restart = async (swoleGptAllowed: Allowed) => {
    await app?.close();
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, profiles: pgProfileStore(() => kit.db, SUPABASE_URL), swoleGpt: source, swoleGptAllowed });
  };
  const call = async (user: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, payload?: object) => {
    const res = await app.inject({ method, url: `/v1/swolegpt${path}`, headers: { authorization: `Bearer ${await kit.token(user)}`, [PROTOCOL_HEADER]: String(SYNC_PROTOCOL) }, ...(payload ? { payload } : {}) });
    return { status: res.statusCode, body: res.json() as Record<string, unknown> };
  };
  const access = async (user: string) => {
    const r = await call(user, 'GET', '/access');
    assert.equal(r.status, 200);
    return swoleGptAccessSchema.strict().parse(r.body).access;
  };
  /** The doors that turn them away for not being let in; whatever the others answer, it isn't that. */
  const shut = async (user: string, doors: readonly (typeof DOORS)[number][] = DOORS) => {
    const out: string[] = [];
    for (const [method, path] of doors) {
      const r = await call(user, method, path, method === 'POST' || method === 'PUT' ? {} : undefined);
      if (r.body.code === SWOLEGPT_CLOSED) {
        assert.equal(r.status, 403);
        out.push(`${method} ${path}`);
      }
    }
    return out;
  };
  const ALL = DOORS.map(([m, p]) => `${m} ${p}`);
  const over = async (user: string) => {
    for (;;) {
      const r = await call(user, 'GET', '');
      if (r.body.state !== 'saving') return r;
      await new Promise((done) => setTimeout(done, 50));
    }
  };
  const begin = async (user: string) => {
    const r = await call(user, 'POST', '/start', { timeZone: 'Asia/Kolkata' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const back = new URL((await fetch(String(r.body.url), { redirect: 'manual' })).headers.get('location')!);
    return { state: back.searchParams.get('state')!, code: back.searchParams.get('code')! };
  };
  const lookAt = async (user: string) => {
    const v = swoleGptViewSchema.parse((await call(user, 'POST', '/finish', await begin(user))).body);
    assert.ok(v.state === 'review', JSON.stringify(v).slice(0, 800));
    return v.review;
  };
  const save = async (user: string, review: SwoleGptReview) => {
    assert.equal((await call(user, 'POST', '/save', settled(review))).status, 202);
    const v = await over(user);
    assert.equal(v.body.state, 'saved', JSON.stringify(v.body).slice(0, 500));
  };
  const undo = async (user: string) => {
    const r = await call(user, 'POST', '/undo');
    assert.equal(r.status, 202, JSON.stringify(r.body));
    return over(user);
  };
  const rows = (table: string, user: string) => Number(kit.pg.sql(`select count(*) from app.${table} where owner_id = '${user}';`));
  /** Every row they own in every table, value by value: one line a table, with its count and a sum of its contents. */
  const everything = (user: string) =>
    kit.pg.sql(`select name || ' ' || (xpath('/row/c/text()', query_to_xml('select count(*) || '' '' || coalesce(md5(string_agg(t::text, ''|'' order by t::text)), '''') as c from app.' || name || ' t where owner_id = ''${user}''', false, true, '')))[1]::text from sync.tables order by name;`).split('\n').filter((l) => !/ 0 $/.test(l));

  before(async () => {
    kit = await startKit([SMALL, LARGE, OTHER]);
    const all = `array['${SMALL}','${LARGE}','${OTHER}']::uuid[]`;
    kit.pg.sql(`set swole.purging = 'on'; update app.profiles set username = 'p' || right(replace(owner_id::text, '-', ''), 6), display_name = 'P', birth_date = '1995-01-01', sex = 'male', onboarded_at = now() where owner_id = any(${all});
      insert into app.consents (owner_id, id, purpose, notice_version, granted_at) select o, gen_random_uuid(), 'health_data', '1', now() from unnest(${all}) o; reset swole.purging;`);
    // Something of their own from before, which nothing here may touch.
    for (const [i, owner] of [SMALL, LARGE].entries())
      kit.pg.api({ owner, kind: 'app', changeSet: u(0xc10 + i) }, `insert into app.workouts (owner_id, id, name, started_at, utc_offset_min, ended_at, updated_at) values ('${owner}', '${u(0xc20 + i)}', 'Mine', '2020-01-01T10:00:00Z', 330, '2020-01-01T11:00:00Z', now());`);
    old = standIn(() => account);
    await new Promise<void>((r) => old.listen(0, '127.0.0.1', r));
    source = swoleGptSource({ address: `http://127.0.0.1:${(old.address() as AddressInfo).port}`, publicUrl: 'https://swole.test', fetch });
  });
  after(async () => {
    await app?.close();
    old?.close();
    await kit?.stop();
  });

  test('nobody: shut for all, and SwoleGPT isn’t told of Swole either', async () => {
    await restart(new Set());
    for (const who of [SMALL, OTHER]) assert.deepEqual([await access(who), await shut(who)], ['none', ALL]);
    for (const url of ['/swolegpt/client.json', '/swolegpt/return?code=1&state=2']) assert.equal((await app.inject({ method: 'GET', url })).statusCode, 403);
  });

  test('one account: every door is open to it and shut to another, who learns nothing of it', async () => {
    await restart(new Set([SMALL]));
    assert.deepEqual([await access(SMALL), await shut(SMALL)], ['open', []]);
    assert.deepEqual([await access(OTHER), await shut(OTHER)], ['none', ALL]);
    assert.deepEqual((await call(OTHER, 'GET', '/access')).body, { access: 'none' });
    assert.equal((await app.inject({ method: 'GET', url: '/swolegpt/client.json' })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/v1/swolegpt/access', headers: { [PROTOCOL_HEADER]: String(SYNC_PROTOCOL) } })).statusCode, 401);
  });

  test('everybody: open to all', async () => {
    await restart('everyone');
    for (const who of [SMALL, OTHER]) assert.deepEqual([await access(who), await shut(who)], ['open', []]);
  });

  test('a sign-in begun while it was open can’t be finished once it isn’t', async () => {
    account = liveAccount(NOW, 3, 'live-other');
    const back = await begin(OTHER);
    await restart(new Set([SMALL]));
    assert.equal((await call(OTHER, 'POST', '/finish', back)).body.code, SWOLEGPT_CLOSED);
    assert.equal(kit.pg.sql(`select count(*) from app.swolegpt_imports where owner_id = '${OTHER}' and export is not null;`), '0');
  });

  test('a small live account comes over whole; taken off the list, its person can still undo it, and nothing else', async () => {
    const was = everything(SMALL);
    account = liveAccount(NOW, 12, 'live-small');
    const review = await lookAt(SMALL);
    // The one that is in no list any more comes as an exercise of their own.
    assert.deepEqual(review.adds, { workouts: 12, templates: 12, routines: 0, exercises: 1, foods: 0, entries: 0, weights: 0 });
    await save(SMALL, review);
    assert.equal(rows('workouts', SMALL), 13);
    // Looking at it once more when they are taken off: that look can't go on, and what they saved is what shows.
    await lookAt(SMALL);
    for (const list of [new Set<string>(), new Set([OTHER])]) {
      await restart(list);
      assert.equal(await access(SMALL), 'undo');
      assert.equal((await call(SMALL, 'GET', '')).body.state, 'saved');
      assert.deepEqual(await shut(SMALL, DOORS.filter(([, p]) => p !== '/undo')), ALL.filter((d) => d !== 'GET ' && d !== 'POST /undo'));
    }
    const gone = await undo(SMALL);
    // Nothing is left to undo, so nothing is left to see.
    assert.deepEqual([gone.status, gone.body.code, await access(SMALL)], [403, SWOLEGPT_CLOSED, 'none']);
    assert.deepEqual(await shut(SMALL), ALL);
    assert.deepEqual(everything(SMALL), was);
  });

  test('a large live account of 1,000 workouts comes over, a second time adds nothing, and an undo takes all of it back', async () => {
    await restart(new Set([LARGE]));
    const was = everything(LARGE);
    account = liveAccount(NOW, 1000, 'live-large');
    const review = await lookAt(LARGE);
    assert.deepEqual([review.adds.workouts, review.adds.templates], [1000, 12]);
    await save(LARGE, review);
    assert.deepEqual([rows('workouts', LARGE), rows('templates', LARGE)], [1001, 12]);
    const whole = everything(LARGE);

    const again = await lookAt(LARGE);
    assert.deepEqual(Object.values(again.adds), [0, 0, 0, 0, 0, 0, 0]);
    await save(LARGE, again);
    assert.deepEqual(everything(LARGE), whole);

    // As Postgres does by itself within a minute or two. Before that it plans this undo badly, and one this large can run
    // into the database's 15 s for a statement: it then says that nothing was changed, and to try again.
    kit.pg.sql('analyze;');
    // The second one is taken back first, then the first.
    assert.equal((await undo(LARGE)).body.state, 'saved');
    assert.deepEqual(everything(LARGE), whole);
    assert.equal((await undo(LARGE)).body.state, 'start');
    assert.deepEqual(everything(LARGE), was);
  });
});
