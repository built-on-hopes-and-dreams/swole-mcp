// The whole import on the harness Postgres, through the API's own doors and a stand-in for SwoleGPT: sign in, look, save,
// look again, undo. Skips without Postgres binaries.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { SWOLEGPT_CLOSED, SYNC_PROTOCOL, PROTOCOL_HEADER, defaultMealSlots, swoleGptChangesSchema, swoleGptViewSchema, type SwoleGptReview, type SwoleGptSave, type SwoleGptView } from '@swole/shared';
import { buildApp } from '../app.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { SUPABASE_URL, startKit, type Kit } from '../db/test-kit.js';
import { pgProfileStore } from '../profile/store.js';
import type { OldAccount } from './input.js';
import { everydayAccount } from './sample-account.js';
import { swoleGptSource } from './source.js';
import { standIn } from './stand-in.js';

const [ME, OTHER, NEW] = [u(0xb1), u(0xb2), u(0xb3)] as const;
const NOW = Date.now();
const user = (owner: string) => ({ owner, kind: 'app' as const, changeSet: randomUUID() });

const settled = (r: SwoleGptReview): SwoleGptSave => ({ review: r.id, overlaps: Object.fromEntries(r.overlaps.map((o) => [o.id, 'both'])), foodDays: Object.fromEntries(r.foodDays.map((d) => [d.day, 'both'])), offers: [], countAll: r.countsAll });

/** As an account whose sets were saved without a body weight. */
const weightless = (a: OldAccount) => ({ ...a, workouts: a.workouts.map((w) => ('exercises' in w ? { ...w, exercises: (w.exercises as { sets: object[] }[]).map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, bodyMassKg: undefined })) })) } : w)) }) as OldAccount;

describe('the SwoleGPT import', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  let old: Server;
  let account: OldAccount;
  const asked: string[] = [];

  const call = async (user: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, payload?: object) => {
    const res = await app.inject({ method, url: `/v1/swolegpt${path}`, headers: { authorization: `Bearer ${await kit.token(user)}`, [PROTOCOL_HEADER]: String(SYNC_PROTOCOL) }, ...(payload ? { payload } : {}) });
    return { status: res.statusCode, body: res.json() as Record<string, unknown> & { message?: string } };
  };
  const view = async (user: string): Promise<SwoleGptView> => swoleGptViewSchema.parse((await call(user, 'GET', '')).body);
  const begun = async (user: string) => {
    const v = await view(user);
    assert.ok(v.state === 'start');
    assert.ok(v.zones.includes('Asia/Kolkata') && !v.zones.includes('Asia/Calcutta') && v.zones.includes('Europe/Kyiv'));
    return { needs: v.needs, timeZone: v.timeZone };
  };
  const over = async (user: string) => {
    for (;;) {
      const v = await view(user);
      if (v.state !== 'saving') return v;
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  /** Goes to the address the app would open, as a browser does, and gives what the app is opened with. */
  const signIn = async (url: string) => {
    const back = (await fetch(url, { redirect: 'manual' })).headers.get('location')!;
    const res = await app.inject({ method: 'GET', url: back.replace('https://swole.test', '') });
    assert.equal(res.statusCode, 302);
    const link = new URL(String(res.headers.location));
    assert.equal(`${link.protocol}//${link.host}${link.pathname}`, 'swole://swolegpt/return');
    return { state: link.searchParams.get('state')!, code: link.searchParams.get('code')! };
  };
  const begin = async (user: string) => {
    const r = await call(user, 'POST', '/start', { timeZone: 'Asia/Kolkata' });
    assert.equal(r.status, 200, r.body.message);
    return signIn(String(r.body.url));
  };
  const lookAt = async (user: string) => {
    const r = await call(user, 'POST', '/finish', await begin(user));
    assert.equal(r.status, 200, r.body.message);
    const v = swoleGptViewSchema.parse(r.body);
    assert.equal(v.state, 'review', JSON.stringify(v).slice(0, 600));
    return (v as Extract<SwoleGptView, { state: 'review' }>).review;
  };
  const rows = (table: string, user = ME) => Number(kit.pg.sql(`select count(*) from app.${table} where owner_id = '${user}';`));
  const everything = () => kit.pg.sql(`select string_agg(t || ' ' || n, ', ' order by t) from (select name as t, (xpath('/row/c/text()', query_to_xml('select count(*) as c from app.' || name || ' where owner_id = ''${ME}''', false, true, '')))[1]::text as n from sync.tables) x where n <> '0';`);

  before(async () => {
    kit = await startKit([ME, OTHER, NEW]);
    kit.pg.sql(`set swole.purging = 'on'; update app.profiles set username = 'p' || right(replace(owner_id::text, '-', ''), 6), display_name = 'P', birth_date = '1995-01-01', sex = 'male', onboarded_at = now() where owner_id in ('${ME}','${OTHER}');
      insert into app.consents (owner_id, id, purpose, notice_version, granted_at) select o, gen_random_uuid(), 'health_data', '1', now() from unnest(array['${ME}','${OTHER}']::uuid[]) o; reset swole.purging;`);
    account = everydayAccount(NOW, 12);
    old = standIn(() => account);
    await new Promise<void>((r) => old.listen(0, '127.0.0.1', r));
    const address = `http://127.0.0.1:${(old.address() as AddressInfo).port}`;
    const source = swoleGptSource({ address, publicUrl: 'https://swole.test', fetch: (async (url: string, init: RequestInit) => (asked.push(new URL(url).pathname), fetch(url, init))) as typeof fetch });
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, profiles: pgProfileStore(() => kit.db, SUPABASE_URL), swoleGpt: source, swoleGptAllowed: 'everyone' });
  });
  after(async () => {
    await app?.close();
    old?.close();
    await kit?.stop();
  });

  test('closed, every door says so and nothing is written', async () => {
    const shut = buildApp({ verifyToken: kit.verify, db: () => kit.db, profiles: pgProfileStore(() => kit.db, SUPABASE_URL), swoleGpt: null, swoleGptAllowed: new Set() });
    const headers = { authorization: `Bearer ${await kit.token(ME)}`, [PROTOCOL_HEADER]: String(SYNC_PROTOCOL) };
    for (const [method, url] of [['GET', '/v1/swolegpt'], ['POST', '/v1/swolegpt/start'], ['POST', '/v1/swolegpt/finish'], ['PUT', '/v1/swolegpt/meals'], ['GET', '/v1/swolegpt/changes'], ['POST', '/v1/swolegpt/save'], ['POST', '/v1/swolegpt/undo'], ['DELETE', '/v1/swolegpt'], ['GET', '/swolegpt/client.json'], ['GET', '/swolegpt/return?code=1&state=2']] as const) {
      const res = await shut.inject({ method, url, headers, ...(method === 'POST' || method === 'PUT' ? { payload: {} } : {}) });
      assert.equal(res.statusCode, 403, `${method} ${url}`);
      assert.equal(res.json().code, SWOLEGPT_CLOSED);
    }
    const access = await shut.inject({ method: 'GET', url: '/v1/swolegpt/access', headers });
    assert.deepEqual([access.statusCode, access.json()], [200, { access: 'none' }]);
    await shut.close();
    assert.equal(rows('swolegpt_imports'), 0);
  });

  test('Swole’s setup and the health notice come first', async () => {
    assert.deepEqual(await begun(NEW), { needs: 'setup', timeZone: null });
    assert.equal((await call(NEW, 'POST', '/start', { timeZone: 'Asia/Kolkata' })).status, 409);
    kit.pg.sql(`set swole.purging = 'on'; update app.profiles set username = 'p' || right(replace(owner_id::text, '-', ''), 6), display_name = 'P', birth_date = '1995-01-01', sex = 'male', onboarded_at = now() where owner_id = '${NEW}'; reset swole.purging;`);
    assert.deepEqual(await begun(NEW), { needs: 'consent', timeZone: null });
    assert.equal((await call(NEW, 'POST', '/start', { timeZone: 'Asia/Kolkata' })).status, 403);
  });

  test('a sign-in works once, for the person who began it', async () => {
    const mine = await begin(ME);
    assert.equal((await call(OTHER, 'POST', '/finish', mine)).status, 409);
    assert.equal((await call(ME, 'POST', '/finish', { ...mine, state: 'made-up' })).status, 409);
    assert.equal((await call(ME, 'POST', '/finish', { ...mine, code: 'made-up' })).status, 424);
    // Tried is used: the next one is a sign-in of its own.
    assert.equal((await call(ME, 'POST', '/finish', mine)).status, 409);
    const next = await begin(ME);
    assert.equal((await call(ME, 'POST', '/finish', next)).status, 200);
    assert.equal((await call(ME, 'POST', '/finish', next)).status, 409);
    assert.deepEqual([...new Set(asked)], ['/api/auth/oauth2/token', '/v1/export']);
    assert.equal(kit.pg.sql(`select count(*) from app.swolegpt_imports where oauth_state is not null or code_verifier is not null;`), '0');
    // Given up, it is gone.
    assert.equal((await call(ME, 'DELETE', '')).status, 200);
    assert.deepEqual(await begun(ME), { needs: null, timeZone: null });
    assert.equal(rows('swolegpt_imports'), 0);
  });

  test('looking ties nothing: another person can look at the same account until it is saved', async () => {
    await lookAt(ME);
    await lookAt(OTHER);
    assert.equal(rows('swolegpt_links') + rows('swolegpt_links', OTHER), 0);
    for (const who of [ME, OTHER]) assert.equal((await call(who, 'DELETE', '')).status, 200);
  });

  let first: string;
  test('a save or an undo that fails on the way changes nothing, and says so', async () => {
    const review = await lookAt(ME);
    const before = everything();
    kit.pg.sql(`create function app.no_more() returns trigger language plpgsql as $$ begin raise exception 'no more'; end $$; create trigger no_more before insert or delete on app.food_entries for each statement execute function app.no_more();`);
    assert.equal((await call(ME, 'POST', '/save', settled(review))).status, 202);
    const stopped = await over(ME);
    assert.ok(stopped.state === 'review' && /nothing was changed/.test(stopped.failure!));
    assert.equal(everything(), before);
    kit.pg.sql(`alter table app.food_entries disable trigger no_more;`);
    assert.equal((await call(ME, 'POST', '/save', settled(stopped.review))).status, 202);
    const saved = await over(ME);
    assert.ok(saved.state === 'saved' && saved.failure === null);
    const whole = everything();
    kit.pg.sql(`alter table app.food_entries enable trigger no_more;`);
    assert.equal((await call(ME, 'POST', '/undo')).status, 202);
    const kept = await over(ME);
    assert.ok(kept.state === 'saved' && /nothing was changed/.test(kept.failure!));
    assert.equal(everything(), whole);
    kit.pg.sql(`drop trigger no_more on app.food_entries; drop function app.no_more();`);
    assert.equal((await call(ME, 'POST', '/undo')).status, 202);
    assert.equal((await over(ME)).state, 'start');
  });

  test('what is looked at is what is saved, whole', async () => {
    const review = await lookAt(ME);
    assert.deepEqual(review.adds, { workouts: 48, templates: 3, routines: 1, exercises: 1, foods: 2, entries: 420, weights: 12 });
    assert.ok(review.left.some((r) => r.rule === 'workout-empty'));
    assert.ok(review.changed.some((r) => r.rule === 'workout-end'));
    assert.equal(review.offers.filter((o) => o.rule).length, 6);
    for (const { rule, count } of [...review.changed, ...review.left]) {
      const page = swoleGptChangesSchema.parse((await call(ME, 'GET', `/changes?rule=${rule}`)).body);
      assert.equal(page.changes.length, Math.min(count, 100));
      for (const c of page.changes) assert.ok(c.what && !/undefined|\[object|NaN/.test(JSON.stringify(c)), JSON.stringify(c));
    }
    assert.deepEqual(await call(ME, 'POST', '/save', { ...settled(review), review: 'another' }).then((r) => r.status), 409);
    // Two rules for one exercise: they have to pick.
    const both = review.offers.filter((o) => o.rule && review.offers.some((x) => x.rule && x !== o && x.exerciseId === o.exerciseId));
    assert.equal((await call(ME, 'POST', '/save', { ...settled(review), offers: both.map((o) => o.id) })).status, 400);
    assert.equal(rows('workouts'), 0);

    const bench = review.offers.find((o) => o.exerciseId === 'cat-bench')!;
    const saved = await call(ME, 'POST', '/save', { ...settled(review), offers: [bench.id], countAll: true });
    assert.equal(saved.status, 202, saved.body.message);
    const now = await over(ME);
    assert.equal(now.state, 'saved', JSON.stringify(now).slice(0, 500));
    assert.deepEqual((now as Extract<SwoleGptView, { state: 'saved' }>).adds, review.adds);
    assert.deepEqual([rows('workouts'), rows('templates'), rows('routines'), rows('exercises'), rows('foods'), rows('food_entries'), rows('body_measurements')], [48, 3, 1, 1, 2, 420, 12]);
    // Rice is Swole's own rice; the Australian food is theirs, with its credit.
    assert.equal(kit.pg.sql(`select count(distinct food_id) from app.food_entries where owner_id = '${ME}' and food_id like 'f-%';`), '5');
    assert.match(kit.pg.sql(`select source_note from app.food_revisions where owner_id = '${ME}' and source_note is not null;`), /Food Standards Australia/);
    // Medals are worked out, oldest first; the first of each exercise has none; friends hear nothing.
    assert.ok(Number(kit.pg.sql(`select count(*) from app.workout_records where owner_id = '${ME}';`)) > 20);
    assert.equal(kit.pg.sql(`select count(*) from app.workout_records r join app.workouts w on w.owner_id = r.owner_id and w.id = r.workout_id where r.owner_id = '${ME}' and w.started_at = (select min(started_at) from app.workouts where owner_id = '${ME}');`), '0');
    assert.equal(kit.pg.sql(`select count(*) from private.jobs;`), '0');
    assert.equal(kit.pg.sql(`select climb_from || ' ' || load_step_kg from app.exercise_progressions where owner_id = '${ME}';`), '8 2.5');
    assert.equal(kit.pg.sql(`select count(*) from app.set_type_counts where owner_id = '${ME}' and counts;`), '2');
    first = everything();
  });

  test('one history goes to one Swole account', async () => {
    const r = await call(OTHER, 'POST', '/finish', await begin(OTHER));
    assert.equal(r.status, 409);
    assert.match(r.body.message!, /already linked/);
    assert.equal(rows('swolegpt_links', OTHER), 0);
  });

  test('a second import brings what is new and leaves the rest alone', async () => {
    // One deleted in Swole stays deleted; one done since comes; a day with food in both is asked about.
    const [gone] = kit.pg.sql(`select id from app.workouts where owner_id = '${ME}' order by started_at limit 1;`).split('\n');
    kit.pg.api(user(ME), `delete from app.workouts where owner_id = '${ME}' and id = '${gone}';`);
    // So is a weigh-in, which the new workout, saved without a weight, can't go by any more.
    const [weighed] = kit.pg.sql(`select id from app.body_measurements where owner_id = '${ME}' order by at desc limit 1;`).split('\n');
    kit.pg.api(user(ME), `delete from app.body_measurements where owner_id = '${ME}' and id = '${weighed}';`);
    const last = weightless(account).workouts[47] as Extract<OldAccount['workouts'][number], { startedAt: number }>;
    const at = NOW - 3 * 3_600_000;
    account = { ...account, workouts: [...account.workouts, { ...last, id: 'later', startedAt: at, endedAt: at + 3_600_000 }] };
    const review = await lookAt(ME);
    assert.deepEqual(review.adds, { workouts: 1, templates: 0, routines: 0, exercises: 0, foods: 0, entries: 0, weights: 0 });
    assert.equal((await call(ME, 'POST', '/save', settled(review))).status, 202);
    assert.equal((await over(ME)).state, 'saved');
    assert.equal(rows('workouts'), 48);
    // Nothing new: nothing to add.
    assert.deepEqual(Object.values((await lookAt(ME)).adds), [0, 0, 0, 0, 0, 0, 0]);
    await call(ME, 'DELETE', '');
  });

  test('undo takes back the newest whole, once however often it is asked, and refuses once something in it was changed', async () => {
    // Behind others in the queue the first isn't seen to be under way, so the second waits its turn too.
    const looks = Array.from({ length: 80 }, () => call(NEW, 'GET', '/changes?rule=draft'));
    const both = await Promise.all([call(ME, 'POST', '/undo'), call(ME, 'POST', '/undo')]);
    await Promise.all(looks);
    assert.deepEqual(both.map((b) => b.status).sort(), [202, 409]);
    assert.match(both.find((b) => b.status === 409)!.body.message!, /done already|being saved/);
    const v = await over(ME);
    assert.equal(v.state, 'saved');
    assert.equal(rows('workouts'), 47);
    // The first one has a workout that was deleted since.
    const no = await call(ME, 'POST', '/undo');
    assert.equal(no.status, 409, no.body.message);
    assert.equal(rows('workouts'), 47);
  });

  test('training and food in both apps are each asked about, and Swole’s alone can stay', async () => {
    // Someone new to it, with a workout and food of their own at the same times, and a meal gone.
    kit.pg.sql(`set swole.purging = 'on'; insert into app.consents (owner_id, id, purpose, notice_version, granted_at) values ('${NEW}', gen_random_uuid(), 'health_data', '1', now()); reset swole.purging;`);
    account = { ...weightless(everydayAccount(NOW, 2)), account: 'old-2' };
    const w = account.workouts[0] as { startedAt: number };
    const slots = defaultMealSlots(NEW);
    const t = (ms: number) => new Date(ms).toISOString();
    kit.pg.api(user(NEW), `
      insert into app.workouts (owner_id, id, name, started_at, utc_offset_min, ended_at, updated_at) values ('${NEW}', '${u(0xb302)}', 'Mine', '${t(w.startedAt + 1_800_000)}', 330, '${t(w.startedAt + 5_400_000)}', now());
      ${slots.map((s, i) => `insert into app.meal_slots (owner_id, id, name, usual_time, position, archived_at) values ('${NEW}', '${s.id}', '${s.name}', '${s.usualTime}', 'a${i}', ${s.name === 'Snacks' ? 'now()' : 'null'});`).join('\n')}
      insert into app.food_entries (owner_id, id, at, utc_offset_min, meal_slot_id, food_id, food_revision, quantity, origin_id) values ('${NEW}', '${u(0xb303)}', '${t(w.startedAt)}', 330, '${slots[0]!.id}', 'f-usda-sr-173944', 1, 100, 'search');
      insert into app.data_sources (owner_id, id, kind, label) values ('${NEW}', '${u(0xb304)}', 'manual', 'Typed') on conflict do nothing;
      insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, value, source_id) select '${NEW}', '${u(0xb305)}', '${t((account.weights[0] as { recordedAt: number }).recordedAt + 60_000)}', 330, 'weight', 70, id from app.data_sources where owner_id = '${NEW}' and kind = 'manual' limit 1;`);
    /** What was theirs in Swole before, whole. */
    const mine = () => kit.pg.sql(['workouts', 'food_entries', 'body_measurements'].map((x) => `select t::text from app.${x} t where owner_id = '${NEW}' and id::text = any(array['${u(0xb302)}','${u(0xb303)}','${u(0xb305)}'])`).join(' union all ') + ' order by 1;');
    const before = mine();
    assert.equal(before.split('\n').length, 3);
    const r = await call(NEW, 'POST', '/finish', await begin(NEW));
    assert.deepEqual(r.body, { state: 'meals', missing: ['snacks'], slots: slots.filter((s) => s.name !== 'Snacks').map((s) => ({ id: s.id, name: s.name })) }, JSON.stringify(r.body).slice(0, 400));
    const picked = swoleGptViewSchema.parse((await call(NEW, 'PUT', '/meals', { meals: { snacks: slots[1]!.id } })).body);
    assert.equal(picked.state, 'review');
    const { review } = picked as Extract<SwoleGptView, { state: 'review' }>;
    assert.equal(review.overlaps.length, 1);
    assert.equal(review.adds.weights, 1);
    assert.deepEqual(review.left.filter((l) => l.rule === 'weight-there').map((l) => l.count), [1]);
    assert.deepEqual(review.foodDays.map((d) => [d.old, d.swole]), [[5, 1]]);
    assert.equal((await call(NEW, 'POST', '/save', { ...settled(review), overlaps: {} })).status, 400);
    assert.equal((await call(NEW, 'POST', '/save', { ...settled(review), overlaps: { [review.overlaps[0]!.id]: 'swole' }, foodDays: { [review.foodDays[0]!.day]: 'swole' } })).status, 202);
    assert.equal((await over(NEW)).state, 'saved');
    assert.equal(rows('workouts', NEW), 8);
    assert.equal(rows('body_measurements', NEW), 2);
    assert.equal(mine(), before);
    assert.equal(rows('food_entries', NEW), 70 - 5 + 1);
    // Settled: it isn't asked about again.
    assert.deepEqual((await lookAt(NEW)).overlaps, []);
    await call(NEW, 'DELETE', '');
    // Undone, everything is as it was, and it can all be brought over again, the same.
    assert.equal((await call(NEW, 'POST', '/undo')).status, 202);
    assert.equal((await over(NEW)).state, 'start');
    assert.deepEqual([rows('workouts', NEW), rows('food_entries', NEW), rows('templates', NEW), rows('foods', NEW), rows('exercises', NEW), rows('body_measurements', NEW)], [1, 1, 0, 0, 0, 1]);
    assert.equal(mine(), before);
    const again = await lookAt(NEW);
    assert.deepEqual([again.adds.workouts, again.overlaps.length, again.adds.entries], [8, 1, 70]);
    // Deleting a weigh-in of their own, which its workouts go by, doesn't stand in the way of an undo.
    assert.equal((await call(NEW, 'POST', '/save', { ...settled(again), foodDays: Object.fromEntries(again.foodDays.map((d) => [d.day, 'both'])) })).status, 202);
    assert.equal((await over(NEW)).state, 'saved');
    assert.ok(Number(kit.pg.sql(`select count(*) from app.workouts where owner_id = '${NEW}' and body_mass_kg = 70;`)) > 0);
    kit.pg.api(user(NEW), `delete from app.body_measurements where owner_id = '${NEW}' and id = '${u(0xb305)}';`);
    assert.equal((await call(NEW, 'POST', '/undo')).status, 202);
    assert.equal((await over(NEW)).state, 'start');
    assert.deepEqual([rows('workouts', NEW), rows('food_entries', NEW), rows('body_measurements', NEW)], [1, 1, 0]);
  });

  test('what an import no longer needs doesn’t stay', async () => {
    assert.equal(kit.pg.sql(`select coalesce(max(length(export)), 0) from app.swolegpt_imports where state in ('saved','undone');`), '0');
    // Undone: both change sets go as the app's own do, and every other stays as long as it did.
    const days = (which: string) => kit.pg.sql(`select string_agg(distinct round(extract(epoch from keep_until - now()) / 86400)::int::text, ',') from sync.change_sets where owner_id = '${NEW}' and actor_id = 'swolegpt' and ${which};`);
    assert.equal(days(`(undone_by_id is not null or undoes_id is not null)`), '90');
    assert.match(kit.pg.sql(`select min((extract(day from keep_until - committed_at))::int) from sync.change_sets where owner_id = '${ME}' and actor_id = 'swolegpt' and undone_by_id is null and undoes_id is null;`), /^7\d\d$/);
    // A look left open for a week goes, a newer one stays.
    await lookAt(NEW);
    assert.equal(kit.pg.sql('set role swole_api; select app.forget_left_swolegpt();'), '0');
    kit.pg.sql(`update app.swolegpt_imports set began_at = now() - interval '8 days' where state = 'review';`);
    assert.equal(kit.pg.sql('set role swole_api; select app.forget_left_swolegpt();'), '1');
    assert.equal((await view(NEW)).state, 'start');
  });

  test('a sign-in reads one export, however often it comes back, and one person waits in line once', async () => {
    const back = await begin(NEW);
    asked.length = 0;
    const all = await Promise.all(Array.from({ length: 12 }, () => call(NEW, 'POST', '/finish', back)));
    assert.deepEqual(all.map((a) => a.status).sort(), [200, ...Array<number>(11).fill(409)]);
    assert.equal(asked.filter((p) => p === '/v1/export').length, 1);
    const no = await Promise.all(Array.from({ length: 12 }, () => call(NEW, 'POST', '/save', { ...settled({ overlaps: [], foodDays: [] } as never), review: 'made-up', countAll: false })));
    assert.equal(no.filter((n) => /being saved/.test(n.body.message!)).length, 11);
    assert.equal(no.filter((n) => /changed since you looked/.test(n.body.message!)).length, 1);
    assert.equal((await call(NEW, 'DELETE', '')).status, 200);
  });

  test('a database with no room takes no import, and says so', async () => {
    const at = async (most: number) => {
      const small = buildApp({ verifyToken: kit.verify, db: () => kit.db, profiles: pgProfileStore(() => kit.db, SUPABASE_URL), swoleGpt: swoleGptSource({ address: `http://127.0.0.1:${(old.address() as AddressInfo).port}`, publicUrl: 'https://swole.test', fetch }), swoleGptAllowed: 'everyone', swoleGptMost: most });
      const post = async (path: string, payload: object) => small.inject({ method: 'POST', url: `/v1/swolegpt${path}`, headers: { authorization: `Bearer ${await kit.token(NEW)}`, [PROTOCOL_HEADER]: String(SYNC_PROTOCOL) }, payload });
      return { post, close: () => small.close() };
    };
    const size = Number(kit.pg.sql('select pg_database_size(current_database());'));
    const review = await lookAt(NEW);
    for (const [most, path, body] of [[size - 1, '/start', { timeZone: 'Asia/Kolkata' }], [size + 100_000, '/save', settled(review)]] as const) {
      const full = await at(most);
      const r = await full.post(path, body);
      assert.deepEqual([r.statusCode, /can’t take this import right now/.test((r.json() as { message: string }).message)], [409, true]);
      await full.close();
    }
    assert.equal((await view(NEW)).state, 'review');
    // An undo may use what is kept free of imports, and no more.
    assert.equal((await call(NEW, 'POST', '/save', settled(review))).status, 202);
    assert.equal((await over(NEW)).state, 'saved');
    const full = await at(Number(kit.pg.sql('select pg_database_size(current_database());')) - 40 * 1024 * 1024);
    assert.match(((await full.post('/undo', {})).json() as { message: string }).message, /can’t take this back right now/);
    await full.close();
    assert.equal((await call(NEW, 'POST', '/undo')).status, 202);
    assert.equal((await over(NEW)).state, 'start');
  });

  test('a record no SwoleGPT saved stops it, by name, and nothing is written', async () => {
    const before = everything();
    account = { ...everydayAccount(NOW, 1), account: 'old-everyday' };
    (account.workouts[2] as unknown as { mood: string }).mood = 'good';
    const v = swoleGptViewSchema.parse((await call(ME, 'POST', '/finish', await begin(ME))).body);
    assert.equal(v.state, 'refused');
    assert.match(JSON.stringify(v), /workouts\.2/);
    assert.equal((await call(ME, 'POST', '/save', { review: 'x', overlaps: {}, foodDays: {}, offers: [], countAll: false })).status, 409);
    assert.equal(everything(), before);
    assert.ok(first);
  });
});
