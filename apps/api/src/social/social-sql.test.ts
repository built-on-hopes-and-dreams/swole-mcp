// Friends, privacy and sharing on the new tables (ADR 0029, build spec §9 and §15 step 8), end to end
// on the harness Postgres: the social routes over app.social_*, workouts and shares written by
// commands, tags and record notifications through the jobs worker, and pushes (every notification's push
// is a job). Skips without Postgres.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGENT_SCOPES, CONSENT_NOTICES, SOCIAL_LIMITS, commandByName, commandUuid, copySourceSchema, type FeedPage } from '@swole/shared';
import { buildApp } from '../app.js';
import { runCommand, runMutation } from '../commands/runner.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { startKit, type Kit } from '../db/test-kit.js';
import { drain } from '../jobs/worker.js';
import type { PushMessage } from './push.js';
import { pgSocialStore } from './store.js';

const A = u(1);
const B = u(2);
const MINOR = u(3);
const HIDDEN = u(4);
const BENCH = 'cat-bench-press-powerlifting';
const NAMES: Record<string, string> = { [A]: 'alice', [B]: 'bobby', [MINOR]: 'kiddo', [HIDDEN]: 'hidden' };

describe('friends, privacy and sharing', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  const sent: PushMessage[] = [];
  const tokens: Record<string, string> = {};
  const counters: Record<string, number> = {};
  const push = async (messages: PushMessage[]) => {
    sent.push(...messages);
    return { deadTokens: [] };
  };
  const social = () => pgSocialStore(() => kit.db, (p) => `https://x/${p}`);
  const jobs = () => drain({ db: () => kit.db, social: social(), push, receipts: async () => [], storage: async () => {}, log: app.log });

  const http = async (who: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown) => {
    const res = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]}` }, ...(body !== undefined ? { payload: body as object } : {}) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.statusCode, body: (res.body ? res.json() : null) as any };
  };
  /** One app command from the user's own phone (their sync client). */
  const appCmd = async (who: string, command: string, input: unknown) => {
    const changeId = randomUUID();
    counters[who] = (counters[who] ?? 0) + 1;
    const r = await runMutation(kit.db, who, { id: u(0xc00 + Number.parseInt(who.slice(-2), 16)), deviceId: u(0xd00 + Number.parseInt(who.slice(-2), 16)) },
      { id: counters[who]!, changeId, command, input, issuedAt: new Date().toISOString() }, 0, { commands: commandByName });
    assert.equal(r.status, 'committed', `${command}: ${JSON.stringify(r)}`);
    return changeId;
  };
  /** A finished workout logged by the user's agent. */
  const logged = async (who: string, name: string, o: { load?: number; startedAt?: string } = {}) => {
    const started = o.startedAt ?? new Date(Date.now() - 2 * 3600_000).toISOString();
    const r = await runCommand(kit.db, commandByName('log_workout')!, { userId: who, kind: 'agent', clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES }, {
      name,
      startedAt: started,
      endedAt: new Date(Date.parse(started) + 3600_000).toISOString(),
      exercises: [{ exerciseId: BENCH, sets: [{ values: { load: o.load ?? 100, reps: 5 } }] }],
      idempotencyKey: randomUUID(),
    });
    assert.ok(r.ok, JSON.stringify(r));
    return (r.output as { workout: { id: string } }).workout.id;
  };
  const befriend = async (x: string, y: string) => {
    assert.equal((await http(x, 'POST', '/v1/social/requests', { username: NAMES[y] })).body.result, 'sent');
    await jobs();
    const incoming = (await http(y, 'GET', '/v1/social/requests')).body.incoming;
    const req = incoming.find((r: { from: { id: string } }) => r.from.id === x);
    assert.equal((await http(y, 'POST', `/v1/social/requests/${req.id}/accept`)).body.result, 'accepted');
  };

  before(async () => {
    kit = await startKit([A, B, MINOR, HIDDEN]);
    for (const who of [A, B, MINOR, HIDDEN]) {
      tokens[who] = await kit.token(who);
      const n = Number.parseInt(who.slice(-2), 16);
      kit.pg.sql(`set swole.purging = 'on';
        update app.profiles set username = '${NAMES[who]}', display_name = '${NAMES[who]}', birth_date = '${who === MINOR ? '2012-05-01' : '1990-05-01'}',
          sex = 'unspecified', onboarded_at = now() where owner_id = '${who}';
        reset swole.purging;
        insert into app.devices (owner_id, id, platform, app_version, push_token) values ('${who}', '${u(0xd00 + n)}', 'android', '1.0', 'ExponentPushToken[${NAMES[who]}xxxxxx]');
        insert into sync.clients (id, owner_id, device_id, protocol) values ('${u(0xc00 + n)}', '${who}', '${u(0xd00 + n)}', 1);`);
    }
    await appCmd(HIDDEN, 'update_privacy', { discoverable: false });
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, push, social: social() });
  });
  after(async () => {
    await app?.close();
    await kit?.stop();
  });

  test("agents' tokens never reach friends' data", async () => {
    const agentToken = await kit.token(A, { clientId: 'claude' });
    const res = await app.inject({ method: 'GET', url: '/v1/social/feed', headers: { authorization: `Bearer ${agentToken}` } });
    assert.equal(res.statusCode, 403);
  });

  test('search: prefixes for discoverable adults, the exact username for minors, never the switched-off', async () => {
    const names = async (q: string) => (await http(A, 'GET', `/v1/social/search?q=${q}`)).body.users.map((x: { username: string }) => x.username);
    assert.deepEqual(await names('bob'), ['bobby']);
    assert.deepEqual(await names('kid'), []);
    assert.deepEqual(await names('kiddo'), ['kiddo']);
    assert.deepEqual(await names('hidden'), []);
    assert.equal((await http(A, 'GET', '/v1/social/search?q=b')).status, 400);
  });

  test('requests make friends and push to the other side; a decline stays silent', async () => {
    await befriend(A, B);
    await jobs();
    assert.ok(sent.some((m) => m.to.includes('alice') && m.body.includes('accepted your friend request')));
    assert.ok(sent.some((m) => m.to.includes('bobby') && m.body.includes('sent you a friend request')));
    assert.deepEqual((await http(A, 'GET', '/v1/social/friends')).body.friends.map((f: { username: string }) => f.username), ['bobby']);
    assert.equal((await http(MINOR, 'POST', '/v1/social/requests', { username: 'alice' })).body.result, 'sent');
    const req = (await http(A, 'GET', '/v1/social/requests')).body.incoming[0];
    assert.equal((await http(A, 'POST', `/v1/social/requests/${req.id}/decline`)).body.result, 'declined');
    const card = (await http(MINOR, 'GET', '/v1/social/search?q=alice')).body.users[0];
    assert.equal(card.relationship, 'requested', 'the sender still sees Requested');
  });

  test('the feed: friends get a viewer copy; only-me workouts stay out; a whole-workout share replaces the card', async () => {
    const w = await logged(B, 'Bench day');
    const hidden = await logged(B, 'Private day');
    await appCmd(B, 'update_workout_details', { workoutId: hidden, audience: 'only_me' });
    const feed: FeedPage = (await http(A, 'GET', '/v1/social/feed')).body;
    const names = feed.items.map((i) => i.workout.name);
    assert.ok(names.includes('Bench day'));
    assert.ok(!names.includes('Private day'));
    const item = feed.items.find((i) => i.workout.name === 'Bench day')!;
    assert.equal(item.ref.kind, 'workout');
    assert.equal(item.owner.username, 'bobby');
    // A stranger sees nothing of a private account.
    assert.equal((await http(MINOR, 'GET', '/v1/social/users/bobby/items')).body.items.length, 0);
    // Share the whole workout: the share shows instead of the workout card.
    const shareChange = await appCmd(B, 'create_share', { kind: 'workout', workoutId: w, audience: 'friends', caption: 'New PR' });
    const shareId = commandUuid(shareChange, 1);
    const after = (await http(A, 'GET', '/v1/social/feed')).body.items as FeedPage['items'];
    assert.ok(after.some((i) => i.ref.kind === 'share' && i.ref.id === shareId && i.share?.caption === 'New PR'));
    assert.ok(!after.some((i) => i.ref.kind === 'workout' && i.ref.id === w));
    await appCmd(B, 'delete_share', { shareId });
    assert.ok((await http(A, 'GET', '/v1/social/feed')).body.items.some((i: { ref: { id: string } }) => i.ref.id === w));
  });

  test('cheers and comments notify the owner; the owner removes a cheer; deleting a comment works', async () => {
    const w = await logged(B, 'Cheer me');
    const key = `workout.${B}.${w}`;
    sent.length = 0;
    assert.equal((await http(A, 'PUT', `/v1/social/items/${key}/cheer`)).body.cheered, true);
    assert.equal((await http(A, 'PUT', `/v1/social/items/${key}/cheer`)).body.cheered, true);
    const posted = (await http(A, 'POST', `/v1/social/items/${key}/comments`, { body: 'Strong!' })).body;
    await jobs();
    const toBob = sent.filter((m) => m.to.includes('bobby'));
    assert.equal(toBob.length, 1, 'one push per post per hour for cheers and comments');
    const item = (await http(B, 'GET', `/v1/social/items/${key}`)).body;
    assert.equal(item.cheers, 1);
    assert.equal(item.comments, 1);
    const n = (await http(B, 'GET', '/v1/social/notifications')).body;
    assert.deepEqual(n.items.map((x: { kind: string }) => x.kind).sort().slice(0, 2), ['cheer', 'comment']);
    assert.equal((await http(B, 'DELETE', `/v1/social/items/${key}/cheers/${A}`)).body.result, 'removed');
    assert.equal((await http(B, 'DELETE', `/v1/social/comments/${posted.id}`)).body.result, 'deleted');
    assert.equal((await http(B, 'GET', `/v1/social/items/${key}`)).body.comments, 0);
    await http(B, 'POST', '/v1/social/notifications/read', {});
    assert.equal((await http(B, 'GET', '/v1/social/notifications')).body.unread, 0);
  });

  test('an open app is told at once: a request and its answer to both, a decline to nobody but who declined', async () => {
    const last = () => Number(kit.pg.sql(`select coalesce(max(id), 0) from realtime.messages;`));
    const told = (since: number) => kit.pg.sql(`select coalesce(string_agg(distinct topic, ' ' order by topic), '') from realtime.messages where id > ${since} and event = 'social' and payload = '{}'::jsonb and private;`);
    const of = (...who: string[]) => who.map((w) => `user:${w}`).sort().join(' ');
    let at = last();
    assert.equal((await http(HIDDEN, 'POST', '/v1/social/requests', { username: 'bobby' })).body.result, 'sent');
    assert.equal(told(at), of(HIDDEN, B));
    at = last();
    await jobs();
    assert.equal(told(at), '', 'that its push went out is no news');
    const waiting = async () => (await http(B, 'GET', '/v1/social/requests')).body.incoming.find((r: { from: { id: string } }) => r.from.id === HIDDEN);
    at = last();
    assert.equal((await http(B, 'POST', `/v1/social/requests/${(await waiting()).id}/decline`)).body.result, 'declined');
    assert.equal(told(at), of(B), 'a decline is silent');
    const mine = (await http(HIDDEN, 'GET', '/v1/social/requests')).body.sent[0];
    at = last();
    await http(HIDDEN, 'DELETE', `/v1/social/requests/${mine.id}`);
    assert.equal((await http(HIDDEN, 'POST', '/v1/social/requests', { username: 'bobby' })).body.result, 'sent', 'asked again after taking it back');
    at = last();
    assert.equal((await http(B, 'POST', `/v1/social/requests/${(await waiting()).id}/accept`)).body.result, 'accepted');
    assert.equal(told(at), of(HIDDEN, B));
    assert.equal(Number(kit.pg.sql(`select count(*) from realtime.messages where id > ${at} and event = 'social';`)), 2, 'once each, however many rows changed');
    at = last();
    await http(B, 'DELETE', `/v1/social/friends/${HIDDEN}`);
    assert.equal(told(at), '', "an unfriending isn't told");
    kit.pg.sql(`delete from app.notifications where actor_id = '${HIDDEN}' or recipient_id = '${HIDDEN}';`);
  });

  test('tags: a friend named in a workout is asked; accepting shows it on their profile', async () => {
    const w = await logged(B, 'Together');
    await appCmd(B, 'update_workout_details', { workoutId: w, companions: [A] });
    await jobs();
    const tag = (await http(A, 'GET', '/v1/social/notifications')).body.items.find((x: { kind: string }) => x.kind === 'tag');
    assert.ok(tag, 'a tag notification');
    assert.equal(tag.tagStatus, 'pending');
    assert.equal((await http(A, 'POST', `/v1/social/tags/${tag.item}`, { accept: true })).body.result, 'accepted');
    assert.equal((await http(A, 'POST', `/v1/social/tags/${tag.item}`, { accept: true })).status, 404, 'answered once');
    const mine = (await http(B, 'GET', '/v1/social/users/alice/items')).body.items;
    assert.ok(mine.some((i: { ref: { id: string } }) => i.ref.id === w), "it shows on alice's profile");
    const answered = (await http(A, 'GET', '/v1/social/notifications')).body.items.find((x: { kind: string }) => x.kind === 'tag');
    assert.equal(answered.tagStatus, 'accepted');
  });

  test("friend records notify friends who asked for them, once per workout", async () => {
    await appCmd(A, 'update_privacy', { notify: { friend_record: true } });
    await appCmd(B, 'update_privacy', { audiences: { records: 'friends' } });
    const w = await logged(B, 'Heavy', { load: 180 });
    await jobs();
    await jobs();
    const recs = (await http(A, 'GET', '/v1/social/notifications')).body.items.filter((x: { kind: string; item: string }) => x.kind === 'friend_record' && x.item === `workout.${B}.${w}`);
    assert.equal(recs.length, 1);
    const board = (await http(A, 'GET', '/v1/social/users/bobby/records')).body.records;
    assert.ok(board.some((r: { exerciseId: string }) => r.exerciseId === BENCH));
  });

  test("copying and the leaderboard follow the owner's switches", async () => {
    const w = await logged(B, 'Copy me');
    const copy = await http(A, 'GET', `/v1/social/items/workout.${B}.${w}/copy`);
    assert.equal(copy.status, 200, JSON.stringify(copy.body));
    assert.equal(copy.body.workout.name, 'Copy me');
    // The owner's own exercises come as exercises, not documents (review 1, finding 10).
    const agentB = { userId: B, kind: 'agent' as const, clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
    const own = await runCommand(kit.db, commandByName('create_exercise')!, agentB, {
      name: 'Sled push', muscles: [{ slug: 'quads', share: 1 }], bodyFraction: 0, metrics: ['load', 'reps'], oneSideAtATime: false, idempotencyKey: randomUUID(),
    });
    assert.ok(own.ok, JSON.stringify(own));
    const ownId = (own.output as { exercise: { id: string } }).exercise.id;
    const started = new Date(Date.now() - 3 * 3600_000).toISOString();
    const sled = await runCommand(kit.db, commandByName('log_workout')!, agentB, {
      name: 'Sled day', startedAt: started, endedAt: new Date(Date.parse(started) + 3600_000).toISOString(),
      exercises: [{ exerciseId: ownId, sets: [{ values: { load: 80, reps: 10 } }] }], idempotencyKey: randomUUID(),
    });
    assert.ok(sled.ok, JSON.stringify(sled));
    const sledId = (sled.output as { workout: { id: string } }).workout.id;
    const withOwn = copySourceSchema.parse((await http(A, 'GET', `/v1/social/items/workout.${B}.${sledId}/copy`)).body);
    assert.deepEqual(withOwn.exercises.map((e) => [e.id, e.name, e.imagePath]), [[ownId, 'Sled push', null]]);
    await appCmd(B, 'update_privacy', { allowCopy: false });
    assert.equal((await http(A, 'GET', `/v1/social/items/workout.${B}.${w}/copy`)).status, 403);
    assert.equal((await http(A, 'GET', '/v1/social/leaderboard?tz=0&by=sessions')).body.rows.length, 0);
    await appCmd(A, 'update_privacy', { leaderboard: true });
    await appCmd(B, 'update_privacy', { leaderboard: true });
    const rows = (await http(A, 'GET', '/v1/social/leaderboard?tz=0&by=volume')).body.rows;
    assert.deepEqual(rows.map((r: { user: { username: string } }) => r.user.username).sort(), ['alice', 'bobby']);
  });

  test("a friend's workout counts by its owner's choice; a leaderboard counts everyone by the reader's (ADR 0068)", async () => {
    const started = new Date(Date.now() - 3600_000).toISOString();
    const agentB = { userId: B, kind: 'agent' as const, clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
    const r = await runCommand(kit.db, commandByName('log_workout')!, agentB, {
      name: 'Warm day', startedAt: started, endedAt: new Date(Date.parse(started) + 1800_000).toISOString(),
      exercises: [{ exerciseId: BENCH, sets: [{ type: 'warmup', values: { load: 40, reps: 10 } }, { values: { load: 100, reps: 5 } }] }], idempotencyKey: randomUUID(),
    });
    assert.ok(r.ok, JSON.stringify(r));
    const w = (r.output as { workout: { id: string } }).workout.id;
    const seen = async () => (await http(A, 'GET', '/v1/social/feed')).body.items.find((i: { ref: { id: string } }) => i.ref.id === w).workout.counted as string[];
    const volumeOfB = async (reader: string) => (await http(reader, 'GET', '/v1/social/leaderboard?tz=0&by=volume')).body.rows.find((x: { user: { username: string } }) => x.user.username === 'bobby').volumeKg as number;
    assert.ok(!(await seen()).includes('warmup'));
    const before = await volumeOfB(A);
    await appCmd(B, 'update_profile', { setCounts: { warmup: true } });
    assert.ok((await seen()).includes('warmup'), "the owner's choice");
    assert.equal(await volumeOfB(A), before, "the reader's own rule, not the owner's");
    assert.equal(await volumeOfB(B), before + 400, 'to its owner the same week holds the warm-up');
    await appCmd(B, 'update_profile', { setCounts: { warmup: false } });
  });

  test('see as (S7): only on your own profile does ?as= change who reads it', async () => {
    await appCmd(B, 'update_privacy', { audiences: { stats: 'friends' } });
    const own = (await http(B, 'GET', '/v1/social/users/bobby?tz=0&as=public')).body;
    assert.equal(own.can.stats, false);
    const asFriend = (await http(B, 'GET', '/v1/social/users/bobby?tz=0&as=friend')).body;
    assert.equal(asFriend.can.stats, true);
    assert.ok(asFriend.stats);
    const other = (await http(A, 'GET', '/v1/social/users/bobby?tz=0&as=public')).body;
    assert.equal(other.can.stats, true, 'a friend asking to see as public is still a friend');
  });

  test('a missing or unknown query value is a 400, never read as something else (ADR 0031)', async () => {
    for (const url of ['/v1/social/users/bobby', '/v1/social/users/bobby?tz=IST', '/v1/social/users/bobby?tz=900', '/v1/social/users/bobby?tz=0&as=stranger', '/v1/social/users/bobby/items?as=me',
      '/v1/social/leaderboard?tz=0', '/v1/social/leaderboard?tz=0&by=reps', '/v1/social/leaderboard?by=sessions'])
      assert.equal((await http(B, 'GET', url)).status, 400, url);
  });

  test("friends see diet and sleep summaries only when the owner shares them, never the foods", async () => {
    const agentB = { userId: B, kind: 'agent' as const, clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
    await appCmd(B, 'give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
    const now = Date.now();
    const r = await runCommand(kit.db, commandByName('log_food')!, agentB, { at: new Date(now - 3600_000).toISOString(), items: [{ foodId: 'f-in-roti', amount: 100 }], idempotencyKey: randomUUID() });
    assert.ok(r.ok, JSON.stringify(r));
    const s = await runCommand(kit.db, commandByName('log_sleep')!, agentB, {
      startAt: new Date(now - 10 * 3600_000).toISOString(), endAt: new Date(now - 2 * 3600_000).toISOString(), idempotencyKey: randomUUID(),
    });
    assert.ok(s.ok, JSON.stringify(s));
    const hidden = (await http(A, 'GET', '/v1/social/users/bobby?tz=0')).body;
    assert.deepEqual([hidden.can.diet, hidden.diet, hidden.can.sleep, hidden.sleep], [false, null, false, null], 'only me by default');
    await appCmd(B, 'update_privacy', { audiences: { diet: 'friends', sleep: 'friends' } });
    const shown = (await http(A, 'GET', '/v1/social/users/bobby?tz=0')).body;
    assert.equal(shown.diet.daysLogged, 1);
    assert.ok(shown.diet.proteinAvgG > 5, JSON.stringify(shown.diet));
    assert.equal(shown.sleep.nights, 1);
    assert.ok(Math.abs(shown.sleep.avgTotalSleepS - 8 * 3600) < 1, JSON.stringify(shown.sleep));
    assert.equal(shown.sleep.upTo, true, 'a hand-entered night without awake time');
    assert.equal(shown.diet.proteinAtLeast, false);
    assert.ok(!JSON.stringify(shown).includes('f-in-roti'), 'never the foods');
    // Body: the trend's direction and rate, the rate hidden when the owner hides numbers.
    for (let i = 0; i < 10; i++)
      assert.ok((await runCommand(kit.db, commandByName('log_weight')!, agentB, { massKg: 80 - i * 0.2, at: new Date(now - (10 - i) * 86_400_000).toISOString(), idempotencyKey: randomUUID() })).ok);
    await appCmd(B, 'update_privacy', { audiences: { body: 'friends' } });
    const body = (await http(A, 'GET', '/v1/social/users/bobby?tz=0')).body;
    assert.equal(body.bodyTrend.direction, 'down', JSON.stringify(body.bodyTrend));
    assert.ok(Math.abs(body.bodyTrend.rateKgPerWeek + 1.4) < 1e-6, JSON.stringify(body.bodyTrend));
    await appCmd(B, 'update_lifestyle_settings', { hideNumbers: true });
    const hiddenRate = (await http(A, 'GET', '/v1/social/users/bobby?tz=0')).body.bodyTrend;
    assert.deepEqual([hiddenRate.direction, hiddenRate.rateKgPerWeek], ['down', null]);
    await appCmd(B, 'update_privacy', { audiences: { body: 'only_me' } });
    assert.equal((await http(A, 'GET', '/v1/social/users/bobby?tz=0')).body.bodyTrend, null);
  });

  test('my privacy reads my own rows; minors are flagged', async () => {
    const mine = (await http(B, 'GET', '/v1/social/me')).body;
    assert.equal(mine.settings.allowCopy, false);
    assert.equal(mine.minor, false);
    assert.equal((await http(MINOR, 'GET', '/v1/social/me')).body.minor, true);
  });

  test('block ends the friendship and removes notifications both ways; reports reach only admins', async () => {
    assert.equal((await http(A, 'POST', '/v1/social/reports', { userId: B, reason: 'spam', note: '', item: null, commentId: null, block: true })).body.result, 'reported');
    assert.equal((await http(A, 'GET', '/v1/social/friends')).body.friends.length, 0);
    assert.equal((await http(B, 'GET', '/v1/social/notifications')).body.items.filter((x: { actor: { id: string } }) => x.actor.id === A).length, 0);
    assert.equal((await http(A, 'GET', '/v1/social/users/bobby?tz=0')).status, 404);
    assert.equal((await http(A, 'GET', '/v1/admin/reports')).status, 404);
    assert.equal((await http(A, 'DELETE', `/v1/social/blocks/${B}`)).body.result, 'unblocked');
    assert.ok(SOCIAL_LIMITS.requestsPerDay > 0);
  });
});
