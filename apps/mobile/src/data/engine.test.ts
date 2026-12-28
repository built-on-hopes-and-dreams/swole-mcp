// The engine with no server (test/node-sqlite.ts testEngine): commands run, show and queue offline;
// a failed sync keeps the queue; a new mirror layout drops the mirror and its overlay but keeps the
// unsent commands; the catalogue bundle fills the device catalogue once; a server-only command is a
// pushed mutation, awaited.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGUE_ACCOUNT, CommandError, type SyncPushRequest } from '@swole/shared';
import { nodeSqlite, testEngine } from '../../test/node-sqlite';
import { applyRelease, bundledRelease, catalogRev, forgetCatalogRevs, prepareCatalogSync } from './catalog';
import { draftsTable, EngineStoppedError, SavedNotShownError, SERVER_CALL_TIMEOUT_MS, ServerTimeoutError } from './engine';
import { prepareUserDb, readMeta, writeMeta } from './schema';

const ME = '00000000-0000-4000-8000-000000000001';

test('offline: a command shows at once and waits in the queue; a sync that cannot reach the server keeps it', async () => {
  const { engine } = testEngine(ME);
  let heard = 0;
  engine.subscribe(['workouts'], () => heard++);
  const r = await engine.run<{ workoutId: string }>('start_workout', { name: 'Garage' });
  assert.equal(heard, 1, 'readers of the table hear the commit');
  assert.equal(engine.read('workouts', { id: r.output.workoutId })[0]?.name, 'Garage');
  await engine.sync();
  assert.equal(engine.status().pending, 1);
  assert.match(engine.status().lastError ?? '', /^0/);
});

test('a refused command writes nothing: the handler, a CHECK or a foreign key', async () => {
  const { engine } = testEngine(ME);
  await assert.rejects(engine.run('add_workout_exercise', { workoutId: '00000000-0000-4000-8000-0000000000aa', exerciseId: 'cat-x' }), { code: 'not_found' });
  await assert.rejects(engine.run('start_workout', { name: 'x'.repeat(81) }), { code: 'invalid' });
  assert.equal(engine.status().pending, 0);
  assert.equal(engine.read('workouts').length, 0);
});

test('an update that only adds to the layout touches nothing the phone held, and asks for a snapshot', async () => {
  const { engine, sql } = testEngine(ME);
  await engine.run('start_workout', { name: 'Kept' });
  writeMeta(sql, 'cursor', '12');
  writeMeta(sql, 'mirror_hash', 'an older build');
  prepareUserDb(sql);
  assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM workouts')!.n, 1);
  assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _pending')!.n, 1);
  assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _shadow')!.n, 1, 'and what the engine notes about them');
  assert.equal(readMeta(sql, 'cursor'), '12');
  assert.equal(readMeta(sql, 'resync'), '1');
});

test('the device catalogue takes the bundle once and is read for the catalogue account', () => {
  const release = {
    domain: 'exercises' as const,
    rev: 3,
    since: 0,
    tables: {
      exercises: [{ owner_id: CATALOGUE_ACCOUNT, id: 'cat-test', name: 'Test lift', catalog_rev: 3 }],
      exercise_aliases: [{ owner_id: CATALOGUE_ACCOUNT, exercise_id: 'cat-test', alias: 'Tester' }],
    },
  };
  const { engine, sql } = testEngine(ME, { catalog: [release] });
  assert.equal(engine.read('exercises', { owner_id: CATALOGUE_ACCOUNT })[0]?.name, 'Test lift');
  assert.equal(engine.read('exercises').length, 0, 'the owner has no exercises of their own');
  assert.equal(prepareCatalogSync(sql, () => [bundledRelease(release)], []).length, 0, 'prepared once');
  assert.equal(sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM cat.exercise_search WHERE exercise_search MATCH 'tester'`)!.n, 1);
});

test('a command whose writes change nothing the mirror shows queues nothing, merged or not', async () => {
  // One clock instant, so the template's updated_at is no change either.
  const { engine } = testEngine(ME, { now: () => new Date('2026-12-19T10:00:00.000Z') });
  const t = (await engine.run<{ template: { id: string } }>('create_template', { name: 'Legs', exercises: [] })).output.template.id;
  assert.equal((await engine.run('update_template_note', { templateId: t, note: '' })).changeId, null, 'the note is already empty');
  assert.equal(engine.status().pending, 1);
  assert.ok((await engine.run('update_template_note', { templateId: t, note: 'slow' })).changeId);
  assert.equal(engine.status().pending, 2);
  assert.equal((await engine.run('update_template_note', { templateId: t, note: 'slow' })).changeId, null, 'merging the same note changes nothing');
  assert.equal(engine.status().pending, 2);
});

test('a push reads its batch under the lock: an edit coalescing while the push starts is sent, never lost', async () => {
  const pushed = new Map<number, unknown>();
  const { engine, sql } = testEngine(ME, {
    transport: {
      register: async () => ({ clientId: 'c', lastMutationId: 0 }),
      push: async (b) => {
        for (const m of b.mutations) pushed.set(m.id, m.input);
        return { results: b.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: 1, notices: [] })), lastMutationId: b.mutations.at(-1)!.id };
      },
    },
  });
  writeMeta(sql, 'registered', '1');
  const t = (await engine.run<{ template: { id: string } }>('create_template', { name: 'Legs', exercises: [] })).output.template.id;
  await engine.run('update_template_note', { templateId: t, note: 'a' });
  // The merge is running (its handler awaits reads) when the push starts.
  const merging = engine.run('update_template_note', { templateId: t, note: 'ab' });
  const syncing = engine.sync();
  await Promise.all([merging, syncing]);
  // What each mutation sent is what it holds: a merge never lands in a mutation after it was read for sending.
  for (const r of sql.getAllSync<{ id: number; input: string; result: string | null }>('SELECT id, input, result FROM _pending'))
    if (r.result != null) assert.deepEqual(pushed.get(r.id), JSON.parse(r.input), `mutation ${r.id}`);
  const notes = sql.getAllSync<{ input: string }>(`SELECT input FROM _pending WHERE command = 'update_template_note'`).map((r) => JSON.parse(r.input).note);
  assert.ok(notes.includes('ab'), 'the merged note is kept');
});

test("a draft's write is heard by readers of its kind alone (an editor's autosave re-renders no profile screen)", () => {
  const { engine } = testEngine(ME);
  let onboarding = 0;
  let templates = 0;
  engine.subscribe([draftsTable('onboarding')], () => onboarding++);
  engine.subscribe([draftsTable('template')], () => templates++);
  engine.drafts.put('template', 'new', { name: 'Push' });
  assert.deepEqual([onboarding, templates], [0, 1]);
  engine.drafts.put('onboarding', 'units', true);
  assert.deepEqual([onboarding, templates], [1, 1]);
});

test('the catalogue release is read from the file once and kept by every release applied', () => {
  const sql = nodeSqlite();
  let reads = 0;
  const counted = { ...sql, getFirstSync: <T,>(q: string, ...p: Parameters<typeof sql.getFirstSync>[1][]) => (q.includes('cat._meta') && reads++, sql.getFirstSync<T>(q, ...p)) };
  counted.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  prepareCatalogSync(counted, () => [bundledRelease({ domain: 'exercises', rev: 1, since: 0, tables: {} })], []);
  forgetCatalogRevs(counted); // as after a launch: nothing kept yet
  const before = reads;
  assert.equal(catalogRev(counted, 'exercises'), 1);
  assert.equal(catalogRev(counted, 'exercises'), 1);
  assert.equal(reads - before, 1, 'one read for many asks');
  applyRelease(counted, { domain: 'exercises', rev: 2, since: 1, tables: { exercises: [{ owner_id: CATALOGUE_ACCOUNT, id: 'cat-x', name: 'X', catalog_rev: 2 }] } });
  const after = reads;
  assert.equal(catalogRev(counted, 'exercises'), 2);
  assert.equal(reads, after, 'the release applied set it');
});

test('a server too new for this app (426, on a push or a pull) is heard on _status, the queue is kept, and no more syncs run', async () => {
  let pushes = 0;
  const { engine, sql } = testEngine(ME, {
    transport: {
      register: async () => ({ clientId: 'c', lastMutationId: 0 }),
      push: async () => {
        pushes++;
        throw Object.assign(new Error('upgrade'), { status: 426, code: 'upgrade_required' });
      },
    },
  });
  writeMeta(sql, 'registered', '1');
  await engine.run('start_workout', { name: 'Kept' });
  let heard = 0;
  engine.subscribe(['_status'], () => heard++);
  await engine.sync();
  assert.equal(engine.status().upgradeRequired, true);
  assert.ok(heard > 0);
  assert.equal(engine.status().pending, 1, 'the queue is kept');
  await engine.sync();
  assert.equal(pushes, 1, 'nothing is sent until the app is updated');

  const refuse = async () => {
    throw Object.assign(new Error('upgrade'), { status: 426, code: 'upgrade_required' });
  };
  const reader = testEngine(ME, { transport: { pull: refuse, snapshot: refuse, catalog: refuse } });
  writeMeta(reader.sql, 'registered', '1');
  await reader.engine.sync();
  assert.equal(reader.engine.status().upgradeRequired, true, 'with nothing to send, reading says it');
});

test('a server-only command (set_username) is pushed as the next mutation and awaited; a refusal is thrown, not listed; out of reach, nothing is queued', async () => {
  const pushed: SyncPushRequest['mutations'] = [];
  let last = 0;
  const { engine, sql } = testEngine(ME, {
    transport: {
      register: async (b) => ({ clientId: b.clientId, lastMutationId: 0 }),
      push: async (b) => {
        pushed.push(...b.mutations);
        last = b.mutations.at(-1)!.id;
        return {
          lastMutationId: last,
          results: b.mutations.map((m) =>
            (m.input as { username?: string }).username === 'taken'
              ? { id: m.id, status: 'rejected' as const, notices: [], error: { error: 'conflict' as const, message: 'That already exists.', detail: { path: ['username'], reason: 'taken' } } }
              : { id: m.id, status: 'committed' as const, seq: m.id, notices: [] },
          ),
        };
      },
      pull: async () => ({ rows: [], cursor: 0, more: false, lastMutationId: last, catalog: { exercises: 0, foods: 0 } }),
    },
  });
  writeMeta(sql, 'cursor', '0');
  await assert.rejects(engine.run('set_username', { username: 'mike_t' }), /server only/);
  await assert.rejects(engine.online('update_profile', { displayName: 'Mike' }), /runs on the phone/);
  await engine.run('start_workout', { name: 'Garage' });
  const r = await engine.online('set_username', { username: 'mike_t' });
  assert.equal(r.seq, 2);
  assert.deepEqual(
    pushed.map((m) => [m.id, m.command]),
    [
      [1, 'start_workout'],
      [2, 'set_username'],
    ],
    'one numbering for every app write: what was queued goes first',
  );
  await assert.rejects(engine.online('set_username', { username: 'taken' }), (e) => e instanceof CommandError && e.code === 'conflict' && e.detail.reason === 'taken');
  assert.equal(engine.status().pending, 0);
  assert.equal(engine.rejected().length, 0, 'its caller shows the refusal');

  const offline = testEngine(ME);
  await assert.rejects(offline.engine.online('set_username', { username: 'mike_t' }), (e) => (e as { status?: number }).status === 0);
  assert.equal(offline.engine.status().pending, 0, 'not numbered while the server is out of reach');
});

test('a server-only command the server committed while its pull failed: one more sync brings it, or the error says it was saved but is not shown yet', async () => {
  const quiet = { rows: [], cursor: 0, more: false, catalog: { exercises: 0, foods: 0 } };
  const phone = (pullFails: (n: number) => boolean) => {
    let last = 0;
    let pulls = 0;
    const t = testEngine(ME, {
      transport: {
        register: async (b) => ({ clientId: b.clientId, lastMutationId: 0 }),
        push: async (b) => {
          last = b.mutations.at(-1)!.id;
          return { lastMutationId: last, results: b.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: m.id, notices: [] })) };
        },
        pull: async () => {
          if (pullFails(++pulls)) throw Object.assign(new Error('offline'), { status: 0 });
          return { ...quiet, lastMutationId: last };
        },
      },
    });
    writeMeta(t.sql, 'cursor', '0');
    return t.engine;
  };
  // Pulls: 1 the sync before numbering, 2 the one after the push (lost), 3 the one more.
  const once = phone((n) => n === 2);
  const r = await once.online('set_username', { username: 'mike_t' });
  assert.equal(r.seq, 1);
  assert.equal(once.status().pending, 0, 'the one more sync acknowledged it');

  const down = phone((n) => n >= 2);
  await assert.rejects(down.online('set_username', { username: 'mike_t' }), (e) => e instanceof SavedNotShownError);
  assert.equal(down.status().pending, 1, 'it is acknowledged with a later pull');
});

test('a server-only command whose caller is gone (the app was killed while it waited) is not awaited after the restart: its refusal is listed under "Couldn\'t sync"', async () => {
  const quiet = { rows: [], cursor: 0, more: false, lastMutationId: 0, catalog: { exercises: 0, foods: 0 } };
  const first = testEngine(ME, {
    transport: {
      register: async (b) => ({ clientId: b.clientId, lastMutationId: 0 }),
      // The push never answers: the app is killed while "Saving…" shows.
      push: () => new Promise(() => {}),
      pull: async () => quiet,
    },
  });
  writeMeta(first.sql, 'cursor', '0');
  void first.engine.online('set_username', { username: 'taken' });
  while (first.engine.status().pending === 0) await new Promise((r) => setImmediate(r));

  let last = 0;
  const { engine } = testEngine(ME, {
    sql: first.sql,
    transport: {
      register: async (b) => ({ clientId: b.clientId, lastMutationId: 0 }),
      push: async (b) => {
        last = b.mutations.at(-1)!.id;
        return {
          lastMutationId: last,
          results: b.mutations.map((m) => ({ id: m.id, status: 'rejected' as const, notices: [], error: { error: 'conflict' as const, message: 'That already exists.', detail: { path: ['username'], reason: 'taken' } } })),
        };
      },
      pull: async () => ({ ...quiet, lastMutationId: last }),
    },
  });
  await engine.sync();
  assert.equal(engine.status().pending, 0);
  assert.deepEqual(
    engine.rejected().map((r) => r.command),
    ['set_username'],
    'no caller showed it',
  );
});

test('stop: a sync waiting on the server ends there, a command under way finishes first, and nothing touches the file after', async () => {
  let answer!: () => void;
  let asked = 0;
  const { engine } = testEngine(ME, {
    transport: {
      register: () => {
        asked++;
        return new Promise((resolve) => (answer = () => resolve({ clientId: 'c1', lastMutationId: 0 })));
      },
    },
  });
  await engine.run('start_workout', { name: 'Before' });
  const syncing = engine.sync(); // waits on the server
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asked, 1);
  let ran = false;
  const running = engine.run('start_workout', { name: 'Under way' }).then(() => (ran = true));
  const stopped = engine.stop();
  await syncing; // ends at the stop, the answer unread
  answer(); // the server answers late: nothing reads it
  await stopped;
  assert.equal(ran, true, 'asked for before the stop: it ran, and the stop waited for it');
  await running;
  await assert.rejects(engine.run('start_workout', { name: 'After' }), EngineStoppedError);
  assert.throws(() => engine.read('workouts'), EngineStoppedError);
  await engine.sync(); // after the stop: does nothing
  assert.equal(asked, 1);
});

test('endServerCalls: the call in flight is aborted and its sync ends at once; local commands still run, and nothing reaches the server again', async () => {
  let signal!: AbortSignal;
  let asked = 0;
  const { engine } = testEngine(ME, {
    transport: {
      // A server that never answers (a connection gone quiet): only the abort ends it.
      register: (_b, o) => {
        asked++;
        signal = o.signal;
        return new Promise(() => {});
      },
    },
  });
  await engine.run('start_workout', { name: 'Before' });
  const syncing = engine.sync();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asked, 1);
  engine.endServerCalls();
  await syncing; // ends with the call, its answer never read
  assert.equal(signal.aborted, true, 'the transport call was aborted, not left running');
  assert.equal(engine.status().lastError, null, 'an ended call is no sync failure');
  await engine.run('start_workout', { name: 'After' }); // a screen's last write still lands
  assert.equal(engine.read('workouts').length, 2);
  await engine.sync();
  engine.kick();
  await assert.rejects(engine.online('set_username', { username: 'late' }), EngineStoppedError);
  assert.equal(asked, 1, 'no server call after the end');
  await engine.stop();
});

test(`a server call that gets no answer ends after ${SERVER_CALL_TIMEOUT_MS / 1000} s: aborted, the sync fails as unreachable and the next sync can run`, async () => {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 0;
  const signals: AbortSignal[] = [];
  const logged: unknown[] = [];
  const { engine } = testEngine(ME, {
    log: (_m, e) => void logged.push(e),
    setTimeout: (fn, ms) => (timers.set(++next, { fn, ms }), next),
    clearTimeout: (t) => void timers.delete(t as number),
    transport: {
      register: (_b, o) => {
        signals.push(o.signal);
        return new Promise(() => {});
      },
    },
  });
  await engine.run('start_workout', { name: 'Queued' });
  // The run's kick armed the push batch timer: drop it, only the call's deadline matters here.
  timers.clear();
  const syncing = engine.sync();
  await new Promise((r) => setTimeout(r, 0));
  const deadline = [...timers.values()].find((t) => t.ms === SERVER_CALL_TIMEOUT_MS);
  assert.ok(deadline, 'the call has a deadline');
  deadline.fn();
  await syncing;
  assert.equal(signals[0]!.aborted, true);
  assert.equal(engine.status().lastError, `0 timeout: ${new ServerTimeoutError().message}`);
  assert.equal(engine.status().timedOut, true, 'told apart from offline');
  assert.equal(logged.length, 1, 'logged, unlike offline');
  assert.ok(logged[0] instanceof ServerTimeoutError);
  assert.equal(engine.status().pending, 1, 'the command waits for the next sync');
  const again = engine.sync();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(signals.length, 2, 'the sync lock was given back: the next sync calls the server');
  engine.endServerCalls();
  await again;
  await engine.stop();
});

test('a new connection ends the call that waits on the old one, and syncs at once: what was made offline is not held up by it', async () => {
  const signals: AbortSignal[] = [];
  let quiet = true;
  const { engine } = testEngine(ME, {
    log: () => assert.fail('no more than offline is'),
    transport: {
      register: (_b, o) => {
        signals.push(o.signal);
        return quiet ? new Promise(() => {}) : Promise.reject(Object.assign(new Error('reached'), { status: 0 }));
      },
    },
  });
  await engine.run('start_workout', { name: 'Queued' });
  const stuck = engine.sync();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(signals.length, 1);
  quiet = false;
  void engine.reconnected();
  await stuck;
  assert.equal(engine.status().lastError, '0: reached', 'who waited for the first hears how it went over the new connection');
  assert.equal(signals[0]!.aborted, true);
  assert.equal(signals.length, 2, 'the server is asked again');
  assert.equal(engine.status().pending, 1, 'nothing lost');
  await engine.stop();
});

test('offline is not a timeout: a call that never reached the server fails as status 0, not timed out, and is not logged', async () => {
  const logged: unknown[] = [];
  const { engine } = testEngine(ME, { log: (_m, e) => void logged.push(e), transport: { register: () => Promise.reject(Object.assign(new Error('Network request failed'), { status: 0 })) } });
  await engine.sync();
  assert.match(engine.status().lastError ?? '', /^0/);
  assert.equal(engine.status().timedOut, false);
  assert.deepEqual(logged, []);
  await engine.stop();
});

test('a stop whose work under way failed still stops: it rejects with that failure, and nothing touches the file after', async () => {
  const broken = new Error('a log that throws (on purpose)');
  let stopped: Promise<void> | null = null;
  const { engine } = testEngine(ME, {
    // The stop comes while the sync is failing, and the log of that failure throws out of the sync.
    log: () => {
      stopped = engine.stop();
      throw broken;
    },
    // Not a transport failure: the engine logs it.
    transport: { register: () => Promise.reject(new Error('a bug in the transport')) },
  });
  await engine.run('start_workout', { name: 'Kept' });
  await assert.rejects(engine.sync(), broken);
  assert.ok(stopped);
  await assert.rejects(stopped, broken, "the stop says what failed under it");
  assert.throws(() => engine.read('workouts'), EngineStoppedError, 'counts as closed: the host closes the file next');
});

/** A phone whose server refuses the commands `refuse` names an error for and commits the rest; offline until `connect`. */
function refusingPhone(refuse: (m: SyncPushRequest['mutations'][number]) => string | null) {
  let last = 0;
  let online = false;
  const reach = () => {
    if (!online) throw Object.assign(new Error('offline'), { status: 0 });
  };
  const t = testEngine(ME, {
    transport: {
      register: async (b) => (reach(), { clientId: b.clientId, lastMutationId: 0 }),
      push: async (b) => {
        reach();
        last = b.mutations.at(-1)!.id;
        return {
          lastMutationId: last,
          results: b.mutations.map((m) => {
            const error = refuse(m);
            return error ? { id: m.id, status: 'rejected' as const, notices: [], error: { error: error as 'conflict', message: `refused: ${error}`, detail: {} } } : { id: m.id, status: 'committed' as const, seq: m.id, notices: [] };
          }),
        };
      },
      pull: async () => (reach(), { rows: [], cursor: 0, more: false, lastMutationId: last, catalog: { exercises: 0, foods: 0 } }),
    },
  });
  writeMeta(t.sql, 'cursor', '0');
  return { ...t, connect: () => void (online = true) };
}

test('a change undone offline that the server then refuses is not listed under "Couldn\'t sync", and neither is its undo', async () => {
  const p = refusingPhone((m) => (m.command === 'set_photo_key' ? 'conflict' : m.command === 'undo_change' ? 'not_found' : null));
  const named = await p.engine.run('set_photo_key', { keyId: '0123456789abcdef' });
  await p.engine.undo(named.changeId!);
  assert.equal(p.engine.status().pending, 2);
  p.connect();
  await p.engine.sync();
  assert.equal(p.engine.status().pending, 0, 'both answered');
  assert.deepEqual(p.engine.rejected(), [], 'the user had taken it back: nothing to try again');
  assert.deepEqual(p.engine.read('photo_keys'), []);
});

test('a refused undo of a change the server did make is listed, whatever the reason', async () => {
  for (const why of ['conflict', 'not_found']) {
    const p = refusingPhone((m) => (m.command === 'undo_change' ? why : null));
    const w = await p.engine.run('start_workout', { name: 'Garage' });
    await p.engine.undo(w.changeId!);
    p.connect();
    await p.engine.sync();
    assert.deepEqual(p.engine.rejected().map((r) => [r.command, r.error.error]), [['undo_change', why]]);
  }
});

test('an undo of a save whose named part was refused is listed naming a part the server has, so Try again can work', async () => {
  const groupId = '7a1f0c2e-1111-4222-8333-944455556666';
  const p = refusingPhone((m) => (m.command === 'undo_change' ? 'not_found' : m.command === 'set_photo_key' ? 'conflict' : null));
  const made = await p.engine.run('start_workout', { name: 'Garage' }, { groupId });
  const refused = await p.engine.run('set_photo_key', { keyId: '0123456789abcdef' }, { groupId });
  await p.engine.undo(refused.changeId!);
  p.connect();
  await p.engine.sync();
  assert.deepEqual(
    p.engine.rejected().map((r) => [r.command, r.input]).sort(),
    [
      ['set_photo_key', { keyId: '0123456789abcdef' }],
      ['undo_change', { changeId: made.changeId }],
    ],
    'the save partly stands, so the part refused is told too',
  );
});

test('a username the server saved but this phone cannot show yet stays known after a restart, and goes once its row arrives', async () => {
  let last = 0;
  let pulls = true;
  const transport = {
    register: async (b: { clientId: string }) => ({ clientId: b.clientId, lastMutationId: 0 }),
    push: async (b: SyncPushRequest) => {
      last = b.mutations.at(-1)!.id;
      pulls = false;
      return { lastMutationId: last, results: b.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: m.id, notices: [] })) };
    },
    pull: async () => {
      if (!pulls) throw Object.assign(new Error('offline'), { status: 0 });
      return { rows: [], cursor: 0, more: false, lastMutationId: last, catalog: { exercises: 0, foods: 0 } };
    },
  };
  const first = testEngine(ME, { transport });
  writeMeta(first.sql, 'cursor', '0');
  assert.deepEqual(first.engine.savedNotShown('set_username'), []);
  await assert.rejects(first.engine.online('set_username', { username: 'mike_t' }), (e) => e instanceof SavedNotShownError);
  assert.deepEqual(first.engine.savedNotShown('set_username'), [{ username: 'mike_t' }]);
  const again = testEngine(ME, { transport, sql: first.sql });
  assert.deepEqual(again.engine.savedNotShown('set_username'), [{ username: 'mike_t' }], 'the form is still locked after a restart');
  pulls = true;
  await again.engine.sync();
  assert.deepEqual(again.engine.savedNotShown('set_username'), []);
});
