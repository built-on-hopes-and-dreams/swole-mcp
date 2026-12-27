// Photos and videos of a workout (ADR 0088) on the harness Postgres: who may open each file (asked as
// Storage asks, by the person's own token), what a friend's feed carries, where one goes when its set
// or exercise is removed, and what happens to its files. Skips without Postgres.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { WORKOUT_MEDIA, commandByName, type FeedItem } from '@swole/shared';
import { buildApp } from '../app.js';
import { runMutation } from '../commands/runner.js';
import { PG_BIN } from '../db/pg-harness.js';
import { u } from '../db/sql-fixtures.js';
import { startKit, type Kit } from '../db/test-kit.js';
import { pgSocialStore } from './store.js';

const ME = u(1);
const FRIEND = u(2);
const STRANGER = u(3);
const BENCH = 'cat-bench-press-powerlifting';
const byte = (who: string) => Number.parseInt(who.slice(-2), 16);

describe('photos and videos of a workout', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  let app: ReturnType<typeof buildApp>;
  const counters: Record<string, number> = {};
  const send = async (command: string, input: unknown, who = ME) => {
    const changeId = randomUUID();
    counters[who] = (counters[who] ?? 0) + 1;
    const r = await runMutation(kit.db, who, { id: u(0xc00 + byte(who)), deviceId: u(0xd00 + byte(who)) }, { id: counters[who]!, changeId, command, input, issuedAt: new Date().toISOString() }, 0, {
      commands: commandByName,
    });
    return { ...r, changeId };
  };
  const cmd = async (command: string, input: unknown) => {
    const r = await send(command, input);
    assert.equal(r.status, 'committed', `${command}: ${JSON.stringify(r)}`);
    return r.changeId;
  };
  const one = (sql: string) => kit.pg.sql(sql);

  /** A running workout with two exercises of two sets each. */
  const running = async () => {
    await cmd('start_workout', { name: 'Push' });
    const w = one(`select id from app.workouts where owner_id = '${ME}' and ended_at is null;`);
    for (const _ of [1, 2]) await cmd('add_workout_exercise', { workoutId: w, exerciseId: BENCH });
    const exercises = one(`select string_agg(id::text, ',' order by position) from app.workout_exercises where workout_id = '${w}';`).split(',');
    const sets: string[][] = [];
    for (const e of exercises) {
      while (Number(one(`select count(*) from app.workout_sets where workout_exercise_id = '${e}';`)) < 2) await cmd('add_workout_set', { workoutExerciseId: e });
      sets.push(one(`select string_agg(id::text, ',' order by position) from app.workout_sets where workout_exercise_id = '${e}';`).split(','));
    }
    return { w, exercises, sets };
  };
  const done = (setId: string) => cmd('update_workout_set', { setId, values: { load: 100, reps: 5 } }).then(() => cmd('complete_workout_set', { setId, done: true }));
  const add = async (workoutId: string, at: { exerciseInstanceId?: string; setId?: string } = {}, kind: 'photo' | 'video' = 'photo') => {
    const mediaId = randomUUID();
    await cmd('add_workout_media', { mediaId, workoutId, ...at, kind, width: 1200, height: 1600, ...(kind === 'video' ? { durationMs: 12_000 } : {}) });
    const ext = kind === 'photo' ? 'jpg' : 'mp4';
    one(`insert into storage.objects (bucket_id, name, owner) values ('workout-media', '${ME}/${mediaId}.${ext}', '${ME}'), ('workout-media', '${ME}/${mediaId}-thumb.jpg', '${ME}');`);
    return mediaId;
  };
  const upload = (mediaId: string) => cmd('finish_workout_media_upload', { mediaId });
  /** How many of one's two files this person can open. */
  const opens = (who: string, mediaId: string, claims?: Record<string, unknown>) =>
    Number(kit.pg.sql(`select count(*) from storage.objects where bucket_id = 'workout-media' and name like '%${mediaId}%';`, { role: 'authenticated', uid: who, claims }));
  const feedOf = async (who: string): Promise<FeedItem[]> => {
    const res = await app.inject({ method: 'GET', url: '/v1/social/feed', headers: { authorization: `Bearer ${await kit.token(who)}` } });
    assert.equal(res.statusCode, 200, res.body);
    return res.json().items;
  };
  const place = (id: string) => one(`select coalesce(workout_exercise_id::text, '-') || ' ' || coalesce(set_id::text, '-') from app.workout_media where id = '${id}';`);
  const waiting = (id: string) => Number(one(`select count(*) from private.jobs where kind = 'delete_storage' and done_at is null and payload ->> 'path' like '%${id}%' and run_after > now() + interval '95 days';`));

  before(async () => {
    kit = await startKit([ME, FRIEND, STRANGER]);
    for (const who of [ME, FRIEND, STRANGER])
      kit.pg.sql(`set swole.purging = 'on';
        update app.profiles set username = 'user${byte(who)}', display_name = 'user${byte(who)}', birth_date = '1990-05-01', sex = 'unspecified', onboarded_at = now() where owner_id = '${who}';
        reset swole.purging;
        insert into app.devices (owner_id, id, platform, app_version) values ('${who}', '${u(0xd00 + byte(who))}', 'android', '1.0');
        insert into sync.clients (id, owner_id, device_id, protocol) values ('${u(0xc00 + byte(who))}', '${who}', '${u(0xd00 + byte(who))}', 1);`);
    kit.pg.sql(`insert into app.friendships (user_a, user_b) values (least('${ME}'::uuid, '${FRIEND}'::uuid), greatest('${ME}'::uuid, '${FRIEND}'::uuid));`);
    app = buildApp({ verifyToken: kit.verify, db: () => kit.db, push: async () => ({ deadTokens: [] }), social: pgSocialStore(() => kit.db, (p) => `https://x/${p}`) });
  });
  after(async () => {
    await app?.close();
    await kit?.stop();
  });

  test('a friend opens one only once the workout is finished, shared and its file is up; making it private works at once', async () => {
    const { w, exercises, sets } = await running();
    const pr = await add(w, { exerciseInstanceId: exercises[0]!, setId: sets[0]![0]! }, 'video');
    const whole = await add(w);
    await done(sets[0]![0]!);
    assert.equal(opens(ME, pr), 2);
    await upload(pr);
    assert.equal(opens(FRIEND, pr), 0, 'still running');
    await cmd('update_workout_details', { workoutId: w, audience: 'friends' });
    await cmd('finish_workout', { workoutId: w });
    assert.equal(opens(FRIEND, pr), 2);
    assert.equal(opens(FRIEND, whole), 0, 'not uploaded yet');
    assert.equal(opens(STRANGER, pr), 0);
    assert.equal(opens(ME, pr, { client_id: 'claude' }), 0, "an agent's token");
    assert.equal(opens(FRIEND, pr, { client_id: 'claude' }), 0, "a friend's agent");
    let [item] = await feedOf(FRIEND);
    assert.deepEqual(item!.media, [{ id: pr, exerciseInstanceId: exercises[0], setId: sets[0]![0], kind: 'video', width: 1200, height: 1600, durationMs: 12_000 }]);
    await upload(whole);
    [item] = await feedOf(FRIEND);
    assert.deepEqual(item!.media.map((m) => m.id), [pr, whole]);

    await cmd('set_workout_media_audience', { mediaId: pr, audience: 'only_me' });
    assert.equal(opens(FRIEND, pr), 0);
    assert.equal(opens(ME, pr), 2);
    assert.deepEqual((await feedOf(FRIEND))[0]!.media.map((m) => m.id), [whole]);
    assert.deepEqual((await feedOf(ME))[0]!.media.map((m) => m.id), [pr, whole]);

    await cmd('update_workout_details', { workoutId: w, audience: 'only_me' });
    assert.equal(opens(FRIEND, whole), 0);
    await cmd('update_workout_details', { workoutId: w, audience: 'friends' });
    assert.equal(opens(FRIEND, whole), 2);
    kit.pg.sql(`delete from app.friendships;`);
    assert.equal(opens(FRIEND, whole), 0, 'no longer friends');
    kit.pg.sql(`insert into app.friendships (user_a, user_b) values (least('${ME}'::uuid, '${FRIEND}'::uuid), greatest('${ME}'::uuid, '${FRIEND}'::uuid));`);
    await cmd('delete_workout', { workoutId: w });
  });

  test('a post of one set of a private workout shows that set’s video and nothing else of it', async () => {
    const { w, exercises, sets } = await running();
    const [setOne, setTwo, exerciseOne, all] = [
      await add(w, { exerciseInstanceId: exercises[0]!, setId: sets[0]![0]! }, 'video'),
      await add(w, { exerciseInstanceId: exercises[0]!, setId: sets[0]![1]! }),
      await add(w, { exerciseInstanceId: exercises[0]! }),
      await add(w),
    ];
    for (const m of [setOne, setTwo, exerciseOne, all]) await upload(m);
    for (const s of sets.flat()) await done(s);
    await cmd('update_workout_details', { workoutId: w, audience: 'only_me' });
    await cmd('finish_workout', { workoutId: w });
    const seen = () => [setOne, setTwo, exerciseOne, all].map((m) => opens(FRIEND, m!) === 2);
    assert.deepEqual(seen(), [false, false, false, false]);
    await cmd('create_share', { kind: 'set', workoutId: w, exerciseInstanceId: exercises[0], setId: sets[0]![0], audience: 'friends' });
    assert.deepEqual(seen(), [true, false, false, false]);
    assert.deepEqual((await feedOf(FRIEND))[0]!.media.map((m) => m.id), [setOne]);
    await cmd('create_share', { kind: 'exercise', workoutId: w, exerciseInstanceId: exercises[0], audience: 'friends' });
    assert.deepEqual(seen(), [true, true, true, false]);
    const posts = await feedOf(FRIEND);
    assert.deepEqual(posts.map((p) => [p.share!.kind, p.media.length]).sort(), [['exercise', 3], ['set', 1]]);
    for (const p of posts) await cmd('delete_share', { shareId: p.ref.id });
    assert.deepEqual(seen(), [false, false, false, false]);
    await cmd('delete_workout', { workoutId: w });
  });

  test('a removed set or exercise leaves its photos one level up, also when finishing drops what was not done', async () => {
    const { w, exercises, sets } = await running();
    const onSet = await add(w, { exerciseInstanceId: exercises[0]!, setId: sets[0]![1]! });
    const onLeft = await add(w, { exerciseInstanceId: exercises[0]!, setId: sets[0]![0]! });
    const onOther = await add(w, { exerciseInstanceId: exercises[1]!, setId: sets[1]![0]! });
    await cmd('remove_workout_set', { setId: sets[0]![1] });
    assert.equal(place(onSet), `${exercises[0]} -`);
    await done(sets[0]![0]!);
    await cmd('finish_workout', { workoutId: w });
    assert.equal(place(onLeft), `${exercises[0]} ${sets[0]![0]}`);
    assert.equal(place(onOther), '- -');
    await cmd('delete_workout', { workoutId: w });
  });

  test('deleting one removes its files at once; those of a deleted workout wait as long as it can come back, and stay if it does', async () => {
    const { w, exercises, sets } = await running();
    await done(sets[0]![0]!);
    const a = await add(w, { exerciseInstanceId: exercises[0]! }, 'video');
    const b = await add(w);
    await upload(b);
    await cmd('finish_workout', { workoutId: w });
    await cmd('delete_workout_media', { mediaId: a });
    assert.equal(
      one(`select string_agg(payload ->> 'path', ',' order by payload ->> 'path') from private.jobs where kind = 'delete_storage' and payload ->> 'bucket' = 'workout-media' and run_after <= now() and payload ->> 'path' like '%${a}%';`),
      `${ME}/${a}-thumb.jpg,${ME}/${a}.mp4`,
    );
    const change = await cmd('delete_workout', { workoutId: w });
    assert.equal(waiting(b), 2);
    await cmd('undo_change', { changeId: change, idempotencyKey: randomUUID() });
    assert.equal(waiting(b), 0);
    assert.equal(opens(FRIEND, b), 2);
    await cmd('delete_workout', { workoutId: w });
  });

  test('a workout holds so many and no more; nobody writes into another’s folder', async () => {
    const { w } = await running();
    for (let i = 0; i < WORKOUT_MEDIA.perWorkout; i++) await add(w);
    const r = await send('add_workout_media', { mediaId: randomUUID(), workoutId: w, kind: 'photo', width: 10, height: 10 });
    assert.equal(r.status, 'rejected');
    const as = { role: 'authenticated' as const, uid: STRANGER };
    assert.throws(() => kit.pg.sql(`insert into storage.objects (bucket_id, name, owner) values ('workout-media', '${ME}/${randomUUID()}.jpg', '${STRANGER}');`, as), /row-level security/);
    assert.equal(kit.pg.sql(`select access.workout_media_file('${'-'.repeat(36)}/${'-'.repeat(36)}.jpg');`, as), 'f', 'a name that is no id is refused, not an error');
    assert.equal(kit.pg.sql(`select count(*) from storage.objects where bucket_id = 'workout-media';`, as), '0');
    await cmd('discard_workout', { workoutId: w });
    assert.equal(one(`select count(*) from app.workout_media where workout_id = '${w}';`), '0');
  });
});
