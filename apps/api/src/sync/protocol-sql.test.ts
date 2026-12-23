// The sync protocol on the harness Postgres (build spec §5, §14 "Protocol"): registration, push
// ordering (duplicate, gap, a rejection recorded once under concurrent retries), pull pages on change
// number boundaries with the last image per key, lastMutationId on the last page only, reset below
// the log's horizon, a snapshot that converges under concurrent writes, retention, the live signal's
// clientId and the `overwrote` notice. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGENT_SCOPES, SYNC_PROTOCOL, commandByName, commandUuid, syncPullResponseSchema, syncSnapshotResponseSchema, type SyncPullRow, type SyncSnapshotPlace, type SyncSnapshotTableResponse } from '@swole/shared';
import { buildApp } from '../app.js';
import { runCommand, runMutation, MutationGap, type MutationResult } from '../commands/runner.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { startKit, type Kit } from '../db/test-kit.js';
import { appActor, readUnit } from '../db/unit.js';
import { purge } from '../jobs/worker.js';
import { pullPage, snapshotPage } from './routes.js';

const USER = u(1);
const CLIENT = u(0xc1);
const DEVICE = u(0xd1);
const BENCH = 'cat-bench-press-powerlifting';

describe('sync protocol', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let next = 0;
  const mutation = (command: string, input: unknown, o: { id?: number; changeId?: string; issuedAt?: string; groupId?: string } = {}) => ({
    id: o.id ?? ++next,
    changeId: o.changeId ?? randomUUID(),
    command,
    input,
    issuedAt: o.issuedAt ?? new Date().toISOString(),
    ...(o.groupId ? { groupId: o.groupId } : {}),
  });
  const run = (m: ReturnType<typeof mutation>, baseSeq = 0): Promise<MutationResult> =>
    runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, m, baseSeq, { commands: commandByName });
  const pull = (cursor: number, limit = 500) =>
    readUnit(kit.db, appActor(USER, CLIENT), async (sql) => syncPullResponseSchema.parse(await pullPage(sql, USER, CLIENT, cursor, limit)));
  const head = () => Number(kit.pg.sql(`select seq from sync.state where owner_id = '${USER}';`));
  const http = (method: 'GET' | 'POST', url: string, body?: unknown) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(body ? { payload: body as object } : {}) });

  before(async () => {
    kit = await startKit([USER]);
    token = await kit.token(USER);
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db });
  });
  after(async () => {
    await app?.close();
    await kit?.stop();
  });

  test('register makes the device and the sync client; push and pull need it; another protocol is told to update', async () => {
    const reg = await http('POST', '/v1/sync/register', { clientId: CLIENT, deviceId: DEVICE, platform: 'android', name: 'Pixel', appVersion: '1.0.0', protocol: SYNC_PROTOCOL });
    assert.equal(reg.statusCode, 200, reg.body);
    assert.deepEqual(reg.json(), { clientId: CLIENT, lastMutationId: 0 });
    const old = await http('POST', '/v1/sync/register', { clientId: CLIENT, deviceId: DEVICE, platform: 'android', appVersion: '1.0.0', protocol: SYNC_PROTOCOL + 1 });
    assert.equal(old.statusCode, 426);
    const stranger = await http('POST', '/v1/sync/push', { clientId: u(0xc9), protocol: SYNC_PROTOCOL, baseSeq: 0, mutations: [mutation('start_workout', {}, { id: 1 })] });
    assert.equal(stranger.statusCode, 409);
    const token2 = await http('POST', '/v1/devices/push-token', { deviceId: DEVICE, token: 'ExponentPushToken[abcdefghij]' });
    assert.equal(token2.statusCode, 204);
    assert.equal(kit.pg.sql(`select push_token from app.devices where id = '${DEVICE}';`), 'ExponentPushToken[abcdefghij]');
  });

  test('push: in order, a repeat is a duplicate with its stored outcome, a gap is 409, a refusal is recorded once', async () => {
    const m1 = mutation('start_workout', { name: 'A' });
    const r1 = await http('POST', '/v1/sync/push', { clientId: CLIENT, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations: [m1] });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.equal(r1.json().results[0].status, 'committed');
    const again = await http('POST', '/v1/sync/push', { clientId: CLIENT, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations: [m1] });
    assert.equal(again.json().results[0].status, 'duplicate');
    assert.equal(again.json().results[0].seq, r1.json().results[0].seq);
    const gap = await http('POST', '/v1/sync/push', { clientId: CLIENT, protocol: SYNC_PROTOCOL, baseSeq: 0, mutations: [mutation('start_workout', {}, { id: next + 5 })] });
    assert.equal(gap.statusCode, 409);
    assert.deepEqual(gap.json(), { error: 'gap', expected: next + 1 });
    await assert.rejects(run(mutation('start_workout', {}, { id: next + 5 })), MutationGap);
    // The same refused mutation retried at once from two connections: one rejection, one duplicate.
    const bad = mutation('add_workout_exercise', { workoutId: randomUUID(), exerciseId: BENCH });
    const both = await Promise.all([run(bad), run(bad)]);
    assert.deepEqual(both.map((r) => r.status).sort(), ['duplicate', 'rejected']);
    assert.equal(kit.pg.sql(`select count(*) from sync.change_sets where client_id = '${CLIENT}' and client_mutation_id = ${bad.id};`), '1');
    assert.equal(both.find((r) => r.status === 'duplicate')!.error?.error, 'not_found');
  });

  test('pull: pages end on change numbers, the last image per key wins, lastMutationId comes on the last page', async () => {
    const from = head();
    const m = mutation('start_workout', { name: 'Paged' });
    await run(m);
    const w = commandUuid(m.changeId, 1);
    for (let i = 0; i < 3; i++) assert.equal((await run(mutation('add_workout_exercise', { workoutId: w, exerciseId: BENCH }))).status, 'committed');
    const rows: SyncPullRow[] = [];
    let cursor = from;
    let pages = 0;
    for (;;) {
      const page = await pull(cursor, 4);
      assert.ok(!('reset' in page));
      if (!('rows' in page)) break;
      pages++;
      const seqs = page.rows.map((r) => r.seq);
      assert.ok(seqs.every((s) => s > cursor && s <= page.cursor));
      // A change number is never split across pages.
      const atEdge = kit.pg.json<{ tbl: string; row_key: Record<string, unknown> }[]>(
        `select coalesce(json_agg(distinct jsonb_build_object('tbl', tbl, 'row_key', row_key)), '[]') from sync.change_rows where owner_id = '${USER}' and seq = ${page.cursor};`,
      );
      for (const k of atEdge) assert.ok(page.rows.some((r) => r.tbl === k.tbl && JSON.stringify(r.key) === JSON.stringify(k.row_key)), 'the last change number of a page is whole');
      rows.push(...page.rows);
      assert.equal(page.lastMutationId === undefined, page.more);
      cursor = page.cursor;
      if (!page.more) {
        assert.equal(page.lastMutationId, next);
        break;
      }
    }
    assert.ok(pages > 1, 'more than one page');
    assert.equal(cursor, head());
    // A row changed in several pages arrives as its newest image each time; the workout is there.
    assert.ok(rows.some((r) => r.tbl === 'workouts' && r.key.id === w && r.op === 'upsert'));
    assert.equal(rows.filter((r) => r.tbl === 'workout_exercises').length >= 3, true);
    assert.ok(rows.every((r) => r.by.kind === 'app' && r.by.clientId === CLIENT));
    // Collapse in one page: started and discarded comes as one delete.
    const before = head();
    const m2 = mutation('start_workout', { name: 'Gone' });
    await run(m2);
    const gone = commandUuid(m2.changeId, 1);
    await run(mutation('discard_workout', { workoutId: gone }));
    const page = await pull(before);
    assert.ok('rows' in page);
    const mine = page.rows.filter((r) => r.tbl === 'workouts' && r.key.id === gone);
    assert.deepEqual(mine.map((r) => r.op), ['delete']);
  });

  test('change numbers order as numbers: a page from 0 reaches past 9 to the head', async () => {
    while (head() < 12) await run(mutation('start_workout', { name: 'Ten' }));
    const page = await pull(0);
    assert.ok('rows' in page && !page.more);
    assert.equal(page.cursor, head());
    assert.equal(Math.max(...page.rows.map((r) => r.seq)), head(), 'the newest change is in the page');
  });

  test('the live signal carries the change number and the pushing client; an agent change carries none', async () => {
    const before = Number(kit.pg.sql(`select coalesce(max(id), 0) from realtime.messages;`));
    await run(mutation('start_workout', { name: 'Signal' }));
    const sig = kit.pg.json<{ seq: number; clientId: string | null }>(`select payload from realtime.messages where id > ${before} and event = 'sync' order by id desc limit 1;`);
    assert.deepEqual(sig, { seq: head(), clientId: CLIENT });
    const r = await runCommand(kit.db, commandByName('create_template')!, { userId: USER, kind: 'agent', clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES }, { name: 'Sig', exercises: [], idempotencyKey: randomUUID() });
    assert.ok(r.ok);
    const sig2 = kit.pg.json<{ seq: number; clientId: string | null }>(`select payload from realtime.messages where event = 'sync' order by id desc limit 1;`);
    assert.deepEqual(sig2, { seq: head(), clientId: null });
  });

  test("an app edit over another writer's newer edit of the same column carries an `overwrote` notice", async () => {
    const r = await runCommand(kit.db, commandByName('create_template')!, { userId: USER, kind: 'agent', clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES }, { name: 'Shared', exercises: [], idempotencyKey: randomUUID() });
    assert.ok(r.ok);
    const t = (r.output as { template: { id: string; version: string } }).template;
    const base = head();
    const agentRename = await runCommand(kit.db, commandByName('rename_template')!, { userId: USER, kind: 'agent', clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES }, { templateId: t.id, version: t.version, name: 'By Claude', idempotencyKey: randomUUID() });
    assert.ok(agentRename.ok);
    const mine = await run(mutation('rename_template', { templateId: t.id, name: 'Mine' }), base);
    assert.equal(mine.status, 'committed', JSON.stringify(mine));
    const n = mine.notices.find((x) => x.code === 'overwrote');
    assert.ok(n, JSON.stringify(mine.notices));
    assert.equal(n.detail?.previous, 'By Claude');
    assert.equal(n.detail?.by, 'Claude');
  });

  test('an editor save is one group: undoing one of its changes puts the whole save back', async () => {
    const created = mutation('create_template', { name: 'Grouped', exercises: [{ exerciseId: BENCH, sets: [{ values: { load: 60, reps: 5 } }] }] });
    assert.equal((await run(created)).status, 'committed');
    const t = kit.pg.sql(`select id from app.templates where owner_id = '${USER}' and name = 'Grouped';`);
    const setId = kit.pg.sql(`select id from app.template_sets where template_id = '${t}';`);
    const instance = kit.pg.sql(`select id from app.template_exercises where template_id = '${t}';`);
    const group = randomUUID();
    const first = mutation('update_template_set', { setId, values: { load: 65 } }, { groupId: group });
    for (const m of [first, mutation('add_template_set', { instanceId: instance, values: { load: 70, reps: 3 } }, { groupId: group }), mutation('update_template_note', { templateId: t, note: 'go' }, { groupId: group })])
      { const r = await run(m); assert.equal(r.status, 'committed', `${m.command} ${JSON.stringify(r)}`); }
    const undo = await run(mutation('undo_change', { changeId: first.changeId }));
    assert.equal(undo.status, 'committed', JSON.stringify(undo));
    assert.equal(kit.pg.sql(`select note from app.templates where id = '${t}';`), '');
    assert.equal(kit.pg.sql(`select string_agg(m_load::text, ',') from app.template_sets where template_id = '${t}';`), '60');
    assert.equal(kit.pg.sql(`select count(*) from sync.change_sets where group_id = '${group}' and undone_by_id is not null;`), '3');
  });

  test('a snapshot taken while writes land converges after a pull from its change number', async () => {
    const tables: Record<string, Record<string, unknown>[]> = {};
    let s: number | undefined;
    let from: SyncSnapshotPlace | null = { table: 'profiles', after: null };
    let wrote = false;
    while (from) {
      const at: SyncSnapshotPlace = from;
      const page = await readUnit(kit.db, appActor(USER), async (sql) => snapshotPage(sql, USER, at, s ?? head(), 2));
      s ??= page.s;
      assert.ok(page.tables.reduce((n, t) => n + t.rows.length, 0) <= 2);
      for (const t of page.tables) (tables[t.table] ??= []).push(...t.rows);
      if (!wrote) {
        wrote = true;
        await run(mutation('start_workout', { name: 'During snapshot' }));
      }
      from = page.next;
    }
    // Apply the pull from s on top of the snapshot, as the phone does.
    let cursor = s!;
    for (;;) {
      const page = await pull(cursor);
      if (!('rows' in page)) throw new Error('reset');
      for (const r of page.rows) {
        const list = (tables[r.tbl] ??= []);
        const at = list.findIndex((x) => Object.entries(r.key).every(([k, v]) => x[k] === v));
        if (at >= 0) list.splice(at, 1);
        if (r.op === 'upsert') list.push(r.row!);
      }
      cursor = page.cursor;
      if (!page.more) break;
    }
    for (const [t, rows] of Object.entries(tables)) {
      const server = Number(kit.pg.sql(`select count(*) from app.${t} where owner_id = '${USER}';`));
      assert.equal(rows.length, server, t);
    }
    assert.ok(tables.workouts!.some((w) => w.name === 'During snapshot'));
  });

  test('a whole account comes in one snapshot page, the same rows as one table a request (app build 9)', async () => {
    const get = async (url: string) => {
      const r = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      assert.equal(r.statusCode, 200, r.body);
      return r.json();
    };
    const page = syncSnapshotResponseSchema.parse(await get('/v1/sync/snapshot'));
    assert.equal(page.next, null);
    assert.ok(page.tables.length > 1);
    const old: { table: string; rows: unknown[] }[] = [];
    let requests = 0;
    for (let table: string | null = 'profiles'; table; ) {
      const one = (await get(`/v1/sync/snapshot?table=${table}&s=${page.s}`)) as SyncSnapshotTableResponse;
      requests++;
      if (one.rows.length) old.push({ table, rows: one.rows });
      table = one.next;
    }
    assert.ok(requests > 50, 'the old form asks once a table');
    assert.deepEqual(page.tables, old);
    for (const from of ['nonsense', '{"table":"accounts","after":null}', '{"table":"profiles"}'])
      assert.equal((await app.inject({ method: 'GET', url: `/v1/sync/snapshot?from=${encodeURIComponent(from)}`, headers: { authorization: `Bearer ${token}` } })).statusCode, 400);
  });

  test('retention counts the change sets it drops, so the worker purges every batch (review 1, findings 4 and 11)', async () => {
    const before = Number(kit.pg.sql(`select count(*) from sync.change_sets where owner_id = '${USER}';`));
    const ids = kit.pg.sql(`select string_agg(id::text, ',') from (select id from sync.change_sets where owner_id = '${USER}' and seq > 3 order by seq limit 5) x;`).split(',');
    assert.equal(ids.length, 5);
    kit.pg.sql(`update sync.change_sets set keep_until = now() - interval '1 second' where owner_id = '${USER}' and id in (${ids.map((i) => `'${i}'`).join(',')});`);
    assert.equal(kit.pg.sql(`set role swole_api; select sync.purge_expired(2);`), '2');
    assert.equal(await purge({ db: () => kit.db }, 2), 3);
    assert.equal(await purge({ db: () => kit.db }, 2), 0);
    assert.equal(Number(kit.pg.sql(`select count(*) from sync.change_sets where owner_id = '${USER}';`)), before - 5);
  });

  test('retention drops expired change sets and moves the horizon; a cursor below it is told to reset', async () => {
    kit.pg.sql(`update sync.change_sets set keep_until = now() - interval '1 second' where owner_id = '${USER}' and seq is not null and seq <= 3;`);
    const n = Number(kit.pg.sql(`set role swole_api; select sync.purge_expired(1000);`));
    assert.ok(n > 0);
    const min = Number(kit.pg.sql(`select min_seq from sync.state where owner_id = '${USER}';`));
    assert.ok(min >= 3);
    assert.deepEqual(await pull(0), { reset: true });
    const ok = await pull(min);
    assert.ok('rows' in ok);
    // App change sets are kept 90 days, agents' 2 years (O1).
    assert.equal(kit.pg.sql(`select bool_and(case actor_kind when 'app' then keep_until < committed_at + interval '91 days' else keep_until > committed_at + interval '729 days' end) from sync.change_sets;`), 't');
  });
});
