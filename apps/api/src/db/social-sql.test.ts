// Friends, privacy and sharing SQL (supabase/migrations/20261215130000_social.sql, ADR 0029) on a
// throwaway Postgres: one access rule for everyone else's data, requests and blocks, the feed,
// cheers and comments, tags, notifications and push claims, and shares riding sync.
// Skips without Postgres binaries (pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_PRIVACY, PREVIEW_VIEWER, SOCIAL_LIMITS } from '@swole/shared';
import { PG_BIN, startPg, type As, type Pg } from './pg-harness.ts';

const root = join(import.meta.dirname, '../../../..');
const dir = join(root, 'supabase/migrations');
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(join(dir, f), 'utf8'));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [A, B, C, D, KID] = [1, 2, 3, 4, 5].map(id);
const W1 = '11111111-1111-4111-8111-111111111111';
const W2 = '22222222-2222-4222-8222-222222222222';
const S1 = '33333333-3333-4333-8333-333333333333';
const server: As = { role: 'service_role' };
const as = (uid: string): As => ({ role: 'authenticated', uid });
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'`;

describe('social SQL', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const j = <T,>(sql: string): T => {
    const out = pg.sql(`select to_jsonb(${sql});`, server);
    return (out === '' ? null : JSON.parse(out)) as T;
  };
  const rel = (viewer: string, uid: string) => j<{ relationship: string }>(`public.social_relationship('${viewer}', '${uid}')`).relationship;
  const request = (from: string, uname: string) => j<{ result: string; notification?: string }>(`public.social_request('${from}', '${uname}')`);
  const befriend = (x: string, y: string, yname: string) => {
    request(x, yname);
    const r = pg.sql(`select id from public.friend_requests where from_id = '${x}' and to_id = '${y}' and status = 'pending';`);
    return j<{ result: string }>(`public.social_answer_request('${y}', '${r}', true)`);
  };
  const setSettings = (uid: string, s: unknown) =>
    pg.sql(`insert into public.social_settings (user_id, settings) values ('${uid}', ${q(s)}::jsonb)
            on conflict (user_id) do update set settings = excluded.settings;`);
  const workout = (wid: string, extra: Record<string, unknown> = {}) => ({
    id: wid, startedAt: '2026-12-10T10:00:00.000Z', endedAt: '2026-12-10T11:00:00.000Z', exercises: [], records: [], ...extra,
  });
  const pushAs = (uid: string, changes: unknown[]) =>
    pg.json<{ status: string; error?: string }[]>(`select public.sync_push(${q(changes)}::jsonb);`, as(uid));
  const items = (viewer: string, owner: string | null) =>
    j<{ kind: string; id: string; ownerId: string; showBody: boolean; showRecords: boolean; cheers: number }[]>(
      `public.social_items('${viewer}', ${owner ? `'${owner}'` : 'null'}, null, null, 50)`,
    );

  before(async () => {
    pg = await startPg();
    for (const m of migrations) pg.sql(m);
    const people: [string, string, string][] = [[A, 'alice', '1990-01-01'], [B, 'bob', '1991-01-01'], [C, 'carol', '1992-01-01'], [D, 'dave', '1993-01-01'], [KID, 'kiddo', '2012-01-01']];
    for (const [uid, name, born] of people) {
      pg.sql(`insert into auth.users (id) values ('${uid}');
        update public.profiles set username = '${name}', display_name = '${name}', birth_date = '${born}', sex = 'unspecified',
          stature_m = 1.8, body_mass_kg = 80, units = '{"system":"metric"}', onboarded_at = now() where id = '${uid}';`);
    }
  });
  after(() => pg?.stop());

  test('defaults match the app (DEFAULT_PRIVACY)', () => {
    assert.deepEqual(j(`public.social_default_settings()`), DEFAULT_PRIVACY);
    assert.deepEqual(j(`public.social_settings_of('${A}')`), DEFAULT_PRIVACY);
  });

  test('client tokens call none of it and read none of the social tables', () => {
    assert.throws(() => pg.sql(`select public.social_search('${A}', 'bo', 10);`, as(A)), /permission denied/);
    pg.sql(`insert into public.blocks values ('${C}', '${D}');`);
    assert.equal(pg.sql(`select count(*) from public.blocks;`, as(C)), '0');
    pg.sql(`delete from public.blocks;`);
  });

  test('a mutual request makes friends; decline stays silent; a request back accepts', () => {
    assert.equal(request(A, 'bob').result, 'sent');
    assert.equal(rel(A, B), 'requested');
    assert.equal(rel(B, A), 'incoming');
    // Both sides get the request's id: the sender to cancel it, the receiver to answer it.
    const open = pg.sql(`select id from public.friend_requests where from_id = '${A}' and to_id = '${B}' and status = 'pending';`);
    const reqId = (v: string, u: string) => j<{ requestId: string | null }>(`public.social_relationship('${v}', '${u}')`).requestId;
    assert.equal(reqId(A, B), open);
    assert.equal(reqId(B, A), open);
    assert.equal(request(A, 'bob').result, 'already_requested');
    assert.equal(request(B, 'alice').result, 'accepted', 'asking back accepts');
    assert.equal(rel(A, B), 'friends');
    // Decline: carol still sees Requested.
    assert.equal(request(C, 'dave').result, 'sent');
    const r = pg.sql(`select id from public.friend_requests where from_id = '${C}' and to_id = '${D}';`);
    assert.equal(j<{ result: string }>(`public.social_answer_request('${D}', '${r}', false)`).result, 'declined');
    assert.equal(pg.sql(`select count(*) from public.social_notifications where recipient_id = '${D}' and kind = 'friend_request';`), '0', 'an answered request stops counting as unread');
    assert.equal(rel(C, D), 'requested');
    assert.equal(j<{ requestId: string | null }>(`public.social_relationship('${C}', '${D}')`).requestId, r, 'the sender can still withdraw a declined request');
    assert.equal(rel(D, C), 'none');
    assert.equal(request(C, 'dave').result, 'already_requested');
    assert.equal(request(A, 'nobody').result, 'not_found');
    assert.equal(request(A, 'alice').result, 'not_found');
  });

  test('requests: 30 a day', () => {
    pg.sql(`insert into public.friend_requests (from_id, to_id, status) select '${D}', '${A}', 'cancelled' from generate_series(1, 30);`);
    assert.equal(request(D, 'bob').result, 'rate_limited');
    pg.sql(`delete from public.friend_requests where from_id = '${D}';`);
  });

  test('search: prefix and name for discoverable adults, exact username for minors, never the switched-off or blocked', () => {
    const names = (viewer: string, term: string) => j<{ username: string }[]>(`public.social_search('${viewer}', '${term}', 20)`).map((u) => u.username);
    assert.deepEqual(names(C, 'al'), ['alice']);
    assert.deepEqual(names(C, 'kid'), [], 'a minor is found by exact username only');
    assert.deepEqual(names(C, 'kiddo'), ['kiddo']);
    setSettings(D, { discoverable: false });
    assert.deepEqual(names(C, 'da'), []);
    assert.deepEqual(names(C, 'dave'), [], 'S6 off: not even by exact username');
    assert.deepEqual(names(C, 'a_'), [], '_ is a letter, not a wildcard');
    pg.sql(`delete from public.social_settings where user_id = '${D}';`);
    assert.equal(j<boolean>(`public.social_block('${A}', '${C}')`), true);
    assert.deepEqual(names(C, 'alice'), []);
    assert.equal(j(`public.social_profile('${C}', 'alice')`), null);
    assert.equal(request(C, 'alice').result, 'not_found');
    assert.equal(j<boolean>(`public.social_unblock('${A}', '${C}')`), true);
  });

  test('the access rule: friends, public accounts, minors, only me', () => {
    // Private by default: a stranger sees the header, nothing else.
    const p = j<{ open: boolean; can: Record<string, boolean>; bio: string | null }>(`public.social_profile('${C}', 'alice')`);
    assert.equal(p.open, false);
    assert.equal(p.can.workouts, false);
    // Friend: workouts and records (friends), not stats or body (only me).
    const f = j<{ open: boolean; can: Record<string, boolean>; body: unknown }>(`public.social_profile('${B}', 'alice')`);
    assert.equal(f.can.workouts, true);
    assert.equal(f.can.records, true);
    assert.equal(f.can.stats, false);
    assert.equal(f.can.body, false);
    assert.equal(f.body, null);
    assert.equal(f.can.copy, true);
    // Public account with workouts for everyone: a stranger sees workouts.
    setSettings(A, { account: 'public', audiences: { workouts: 'everyone' } });
    assert.equal(j<{ can: Record<string, boolean> }>(`public.social_profile('${C}', 'alice')`).can.workouts, true);
    // A minor's 'everyone' never reaches strangers.
    setSettings(KID, { account: 'public', audiences: { workouts: 'everyone' } });
    const kid = j<{ account: string; can: Record<string, boolean> }>(`public.social_profile('${C}', 'kiddo')`);
    assert.equal(kid.account, 'private');
    assert.equal(kid.can.workouts, false);
  });

  test('feed: own and friends', () => {
    pushAs(A, [{ seq: 1, entity: 'workout', id: W1, op: 'upsert', updatedAt: '2026-12-10T11:00:00Z', doc: workout(W1) }]);
    pushAs(A, [{ seq: 2, entity: 'workout', id: W2, op: 'upsert', updatedAt: '2026-12-10T11:00:00Z', doc: workout(W2, { audience: 'only_me', startedAt: '2026-12-11T10:00:00.000Z' }) }]);
    assert.deepEqual(items(B, null).map((i) => i.id), [W1], 'an only-me workout stays hidden');
    assert.deepEqual(items(A, null).map((i) => i.id).sort(), [W1, W2].sort(), 'the owner sees both');
    assert.deepEqual(items(C, A).map((i) => i.id), [W1], 'a public profile shows everyone-workouts');
    assert.deepEqual(items(C, null), [], 'strangers are not in my feed');
    // Muted friends drop out of the feed, not the profile.
    assert.equal(j<boolean>(`public.social_mute('${B}', '${A}', true)`), true);
    assert.deepEqual(items(B, null), []);
    assert.deepEqual(items(B, A).map((i) => i.id), [W1]);
    j(`public.social_mute('${B}', '${A}', false)`);
  });

  test('shares: synced as the owner, a whole-workout share replaces the workout card, unshare hides it', () => {
    const share = { id: S1, kind: 'workout', workoutId: W1, caption: 'Leg day', audience: 'friends', includeNote: false, hideWeights: false, createdAt: '2026-12-10T12:00:00.000Z', updatedAt: '2026-12-10T12:00:00.000Z' };
    assert.equal(pushAs(A, [{ seq: 1, entity: 'share', id: S1, op: 'upsert', updatedAt: share.updatedAt, doc: share }])[0]!.status, 'ok');
    assert.deepEqual(items(B, null).map((i) => `${i.kind}:${i.id}`), [`share:${S1}`]);
    // The share follows edits to the workout (the API marks it edited from its content key).
    pushAs(A, [{ seq: 1, entity: 'workout', id: W1, op: 'upsert', updatedAt: '2026-12-10T13:00:00Z', doc: workout(W1, { note: 'x' }) }]);
    assert.deepEqual(items(B, null).map((i) => i.kind), ['share']);
    // Agents can't write shares.
    assert.equal(pg.json<{ status: string }[]>(`select public.sync_push(${q([{ seq: 1, entity: 'share', id: W2, op: 'upsert', updatedAt: share.updatedAt, doc: { ...share, id: W2 } }])}::jsonb);`,
      { role: 'authenticated', uid: A, claims: { client_id: 'c-1' } })[0]!.status, 'rejected');
    // Pull returns it to the owner's phones.
    pg.sql(`set session_replication_role = replica; update public.shares set changed_at = changed_at - interval '1 minute';`);
    const pulled = pg.json<{ entity: string }[]>(`select coalesce(json_agg(r), '[]') from public.sync_pull(null::bigint, null, 100) r;`, as(A));
    assert.ok(pulled.some((r) => r.entity === 'share'));
    pushAs(A, [{ seq: 1, entity: 'share', id: S1, op: 'delete', updatedAt: '2026-12-10T14:00:00Z' }]);
    assert.deepEqual(items(B, null).map((i) => i.kind), ['workout'], 'unshared: the workout card is back');
  });

  test('cheers and comments notify the owner once, blocked people vanish, deleting works for author and owner', () => {
    const before = Number(pg.sql(`select count(*) from public.social_notifications where recipient_id = '${A}';`));
    const c1 = j<{ result: string; notification: string }>(`public.social_cheer('${B}', 'workout', '${A}', '${W1}', true)`);
    assert.equal(c1.result, 'ok');
    j(`public.social_cheer('${B}', 'workout', '${A}', '${W1}', true)`);
    assert.equal(items(A, null).find((i) => i.id === W1)!.cheers, 1);
    assert.equal(j<{ result: string }>(`public.social_cheer('${D}', 'workout', '${A}', '${W2}', true)`).result, 'not_found');
    const cm = j<{ result: string; id: string }>(`public.social_comment('${B}', 'workout', '${A}', '${W1}', 'Nice')`);
    assert.equal(cm.result, 'ok');
    assert.equal(Number(pg.sql(`select count(*) from public.social_notifications where recipient_id = '${A}';`)), before + 2);
    assert.equal(j<unknown[]>(`public.social_comments('${A}', 'workout', '${A}', '${W1}')`).length, 1);
    assert.equal(j<boolean>(`public.social_delete_comment('${C}', '${cm.id}')`), false);
    assert.equal(j<boolean>(`public.social_delete_comment('${A}', '${cm.id}')`), true);
    assert.equal(j<unknown[]>(`public.social_comments('${A}', 'workout', '${A}', '${W1}')`).length, 0);
  });

  test('push claims: switched-off kinds skipped, one cheer or comment push per post per hour', () => {
    pg.sql(`update public.social_notifications set pushed_at = null, push_due = true; insert into public.push_tokens values ('tok-a', '${A}', 'android', now());`);
    const ids = pg.sql(`select string_agg(id::text, ',') from public.social_notifications where recipient_id = '${A}' and kind in ('cheer', 'comment');`).split(',');
    const first = j<{ tokens: string[] }[]>(`public.social_claim_pushes(array[${ids.map((x) => `'${x}'`).join(',')}]::uuid[])`);
    assert.equal(first.length, 1, 'a cheer and a comment on one post: one push');
    assert.deepEqual(first[0]!.tokens, ['tok-a']);
    // The same cheer again (off and on): it owes a push, but the post had one this hour.
    const again = j<string>(`public.social_notify('${A}', 'cheer', '${B}', 'workout.${A}.${W1}', null)`);
    assert.equal(j<unknown[]>(`public.social_claim_pushes(array['${again}']::uuid[])`).length, 0, 'a push on that post went out within the hour');
    setSettings(A, { account: 'public', audiences: { workouts: 'everyone' }, notify: { cheer: false } });
    const n = j<{ notification: string }>(`public.social_cheer('${C}', 'workout', '${A}', '${W1}', true)`).notification;
    assert.equal(j<unknown[]>(`public.social_claim_pushes(array['${n}']::uuid[])`).length, 0);
  });

  test('tags: friends named in a workout get a tag to answer; accepting shows it on their profile; dropping removes it', () => {
    pushAs(A, [{ seq: 1, entity: 'workout', id: W1, op: 'upsert', updatedAt: '2026-12-10T15:00:00Z', doc: workout(W1, { companions: [B, C] }) }]);
    const out = j<string[]>(`public.social_after_workout('${A}', '${W1}')`);
    assert.equal(out.length, 1, 'only the friend is tagged');
    const tag = pg.sql(`select id from public.workout_tags where user_id = '${B}';`);
    assert.equal(j<{ result: string }>(`public.social_answer_tag('${B}', '${tag}', true)`).result, 'ok');
    assert.ok(items(B, B).some((i) => i.id === W1), 'shows on the tagged friend\'s own profile');
    pushAs(A, [{ seq: 1, entity: 'workout', id: W1, op: 'upsert', updatedAt: '2026-12-10T16:00:00Z', doc: workout(W1, { companions: [] }) }]);
    j(`public.social_after_workout('${A}', '${W1}')`);
    assert.equal(pg.sql(`select count(*) from public.workout_tags;`), '0');
  });

  test('friend records notify friends who asked for them, once per workout', () => {
    setSettings(B, { notify: { friend_record: true } });
    const rec = [{ exerciseInstanceId: id(90), setId: id(91), exerciseId: 'x', kind: 'max_load', value: 100, rank: 1 }];
    pushAs(A, [{ seq: 1, entity: 'workout', id: W1, op: 'upsert', updatedAt: '2026-12-10T17:00:00Z', doc: workout(W1, { records: rec }) }]);
    assert.equal(j<string[]>(`public.social_after_workout('${A}', '${W1}')`).length, 1);
    assert.equal(j<string[]>(`public.social_after_workout('${A}', '${W1}')`).length, 0);
  });

  test('copy source and leaderboard follow the owner\'s switches', () => {
    assert.ok(j(`public.social_copy_source('${B}', '${A}', '${W1}')`));
    assert.equal(j(`public.social_copy_source('${C}', '${A}', '${W1}')`), null, 'strangers never copy');
    setSettings(A, { allowCopy: false });
    assert.equal(j(`public.social_copy_source('${B}', '${A}', '${W1}')`), null);
    assert.equal(j<unknown[]>(`public.social_leaderboard('${B}', '2026-12-01')`).length, 0, 'nobody opted in');
    setSettings(A, { leaderboard: true });
    setSettings(B, { leaderboard: true });
    assert.equal(j<unknown[]>(`public.social_leaderboard('${B}', '2026-12-01')`).length, 2);
  });

  test('block ends the friendship and removes notifications both ways', () => {
    assert.equal(j<boolean>(`public.social_block('${B}', '${A}')`), true);
    assert.equal(rel(A, B), 'none');
    assert.equal(pg.sql(`select count(*) from public.social_notifications where (recipient_id = '${A}' and actor_id = '${B}') or (recipient_id = '${B}' and actor_id = '${A}');`), '0');
    assert.deepEqual(items(B, null).filter((i) => i.ownerId === A), []);
    assert.equal(befriend(C, A, 'alice').result, 'accepted');
    assert.equal(rel(C, A), 'friends');
  });
  test('limits: the SQL reads the same numbers as SOCIAL_LIMITS', () => {
    const inSql = ['requestsPerDay', 'pendingRequests', 'requestExpiryDays', 'searchResults', 'searchMinChars', 'captionMax', 'commentMax', 'bioMax', 'feedPage',
      'pushGroupMinutes', 'companionsMax', 'reportNoteMax', 'adultAge', 'notificationsPage'] as const;
    for (const k of inSql) assert.equal(j<number>(`public.social_limit('${k}')`), SOCIAL_LIMITS[k], k);
    // Any other limit is the API's alone; the SQL must not hold a second copy of it.
    for (const k of Object.keys(SOCIAL_LIMITS).filter((x) => !(inSql as readonly string[]).includes(x))) assert.equal(j(`public.social_limit('${k}')`), null, k);
  });

  test('requests: old ones expire and free the pair; 100 pending at most', () => {
    pg.sql(`insert into public.friend_requests (from_id, to_id, status, created_at) values ('${D}', '${KID}', 'pending', now() - interval '31 days');`);
    assert.equal(request(D, 'kiddo').result, 'sent');
    assert.equal(pg.sql(`select string_agg(status, ',' order by created_at) from public.friend_requests where from_id = '${D}' and to_id = '${KID}';`), 'expired,pending');
    pg.sql(`delete from public.friend_requests where from_id = '${D}';
      insert into auth.users (id) select gen_random_uuid() from generate_series(1, 100);
      insert into public.friend_requests (from_id, to_id, status, created_at)
        select '${D}', u.id, 'pending', now() - interval '2 days' from auth.users u where u.id not in ('${A}', '${B}', '${C}', '${D}', '${KID}');`);
    assert.equal(request(D, 'kiddo').result, 'too_many_pending');
    pg.sql(`delete from public.friend_requests where from_id = '${D}';
      delete from auth.users where id not in ('${A}', '${B}', '${C}', '${D}', '${KID}');`);
  });

  test('see as (S7): the preview ids read as a friend and as a stranger, and are a friend of that profile only', () => {
    assert.equal(j(`public.social_preview_friend()`), PREVIEW_VIEWER.friend);
    assert.equal(j(`public.social_preview_public()`), PREVIEW_VIEWER.public);
    // Carol is tagged in a friends-only workout of Dave's: her friend preview must not show it.
    pushAs(D, [{ seq: 1, entity: 'workout', id: W2, op: 'upsert', updatedAt: '2026-12-12T10:00:00Z', doc: workout(W2, { audience: 'friends' }) }]);
    pg.sql(`insert into public.workout_tags (owner_id, workout_id, user_id, status) values ('${D}', '${W2}', '${C}', 'accepted');`);
    const tagged = (viewer: string) => j<{ id: string; ownerId: string }[]>(`public.social_items(${viewer}, '${C}', null, null, 50)`).filter((i) => i.ownerId === D);
    assert.deepEqual(tagged('public.social_preview_friend()'), []);
    pg.sql(`delete from public.workout_tags where owner_id = '${D}';`);
    setSettings(A, {});
    const asFriend = j<{ open: boolean; can: Record<string, boolean> }>(`public.social_profile(public.social_preview_friend(), 'alice')`);
    assert.equal(asFriend.open, true);
    assert.equal(asFriend.can.workouts, true);
    const asPublic = j<{ open: boolean; can: Record<string, boolean> }>(`public.social_profile('00000000-0000-0000-0000-000000000000', 'alice')`);
    assert.equal(asPublic.open, false);
    assert.equal(asPublic.can.workouts, false);
  });

  test('privacy rows: body, stats, friends list and achievements open to friends when set so; stats skip only-me workouts', () => {
    setSettings(A, { audiences: { body: 'friends', stats: 'friends', friends_list: 'friends', achievements: 'friends' } });
    const f = j<{ can: Record<string, boolean>; body: unknown }>(`public.social_profile('${C}', 'alice')`);
    assert.deepEqual([f.can.body, f.can.stats, f.can.friendsList, f.can.achievements], [true, true, true, true]);
    assert.ok(f.body);
    const ws = j<unknown[]>(`public.social_stat_workouts('${C}', '${A}', '2026-12-01')`);
    assert.equal(ws.length, 1, 'the only-me workout is left out');
    assert.equal(j(`public.social_stat_workouts('${D}', '${A}', '2026-12-01')`), null, 'a stranger sees no stats');
    setSettings(A, {});
  });

  test('one item opens however old it is', () => {
    const ws = Array.from({ length: 101 }, (_, i) => {
      const wid = `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`;
      const at = new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString();
      return { seq: i + 1, entity: 'workout', id: wid, op: 'upsert', updatedAt: at, doc: workout(wid, { startedAt: at, endedAt: at }) };
    });
    pushAs(D, ws);
    const oldest = ws[0]!.id;
    assert.equal(j<{ id: string }>(`public.social_item('${D}', 'workout', '${D}', '${oldest}')`)?.id, oldest);
  });

  test('a repeated notification can push again', () => {
    const n = j<string>(`public.social_notify('${A}', 'cheer', '${C}', 'k', null)`);
    pg.sql(`update public.social_notifications set pushed_at = now() - interval '2 hours', push_due = false, read_at = now() where id = '${n}';`);
    assert.equal(j<string>(`public.social_notify('${A}', 'cheer', '${C}', 'k', null)`), n);
    assert.equal(pg.sql(`select (push_due and read_at is null)::text from public.social_notifications where id = '${n}';`), 'true');
    assert.equal(j<unknown[]>(`public.social_claim_pushes(array['${n}']::uuid[])`).length, 1, 'more than an hour later it pushes again');
  });
});
