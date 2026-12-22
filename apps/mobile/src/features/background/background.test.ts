// The background task's run and the one-engine-per-file rule: a run uses the screens' engine when they
// hold one, else opens its own and closes it after (unless a screen took it up meanwhile); the run logs
// today's automatic stacks once, imports, re-plans reminders and syncs, in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { testEngine } from '../../../test/node-sqlite';
import type { Engine } from '../../data/engine';
import { engineRegistry } from '../../data/inUse';
import { backgroundRun, runStop } from './run';

const OWNER = '00000000-0000-4000-8000-00000000bb01';

function registry() {
  const opened: string[] = [];
  const closed: string[] = [];
  const r = engineRegistry({
    open: (id) => {
      opened.push(id);
      return testEngine(id).engine;
    },
    close: (id) => void closed.push(id),
  });
  return { r, opened, closed };
}

test('a background run opens the file only when no screen holds it, and closes what it opened', async () => {
  const { r, opened, closed } = registry();
  await r.withEngine(OWNER, async () => undefined);
  assert.deepEqual([opened.length, closed.length], [1, 1]);
  const screens = testEngine(OWNER).engine;
  const release = r.hold(screens);
  let used: Engine | null = null;
  await r.withEngine(OWNER, async (e) => void (used = e));
  assert.equal(used, screens, 'the screens’ engine, not a second one');
  assert.deepEqual([opened.length, closed.length], [1, 1]);
  release();
  assert.equal(r.engineOf(OWNER), null);
});

test('a screen that takes up the background run’s engine keeps it open', async () => {
  const { r, closed } = registry();
  await r.withEngine(OWNER, async (e) => {
    r.hold(e);
  });
  assert.deepEqual(closed, []);
  assert.ok(r.engineOf(OWNER));
});

test('the screens take the background run’s engine and hold it in one step, so the run’s end does not close it', async () => {
  const { r, opened, closed } = registry();
  let taken: { engine: Engine; release: () => void } | null = null;
  await r.withEngine(OWNER, async (e) => {
    taken = r.take(OWNER); // the user opens the app while the run works
    assert.equal(taken.engine, e, 'the run’s engine, not a second one on the same file');
  });
  assert.deepEqual([opened.length, closed], [1, []], 'still open: the screens hold it');
  taken!.release();
  assert.equal(r.engineOf(OWNER), null);
});

test('the run: after today’s automatic stacks, the health store, reminders, then a sync', async () => {
  const now = new Date('2026-12-15T03:00:00.000Z');
  const { engine, sql } = testEngine(OWNER, { now: () => now });
  sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'manual', NULL, 'Entered by hand', 1, 1)`, OWNER, randomUUID());
  const steps: string[] = [];
  const syncs: string[] = [];
  const real = engine.sync.bind(engine);
  engine.sync = async () => {
    syncs.push('sync');
    await real();
  };
  const order = { syncHealth: async () => void steps.push('health'), planReminders: async () => void steps.push('reminders') };
  await backgroundRun(engine, order, () => false);
  assert.deepEqual([...steps, ...syncs], ['health', 'reminders', 'sync']);
});

test('a sign-out during the run stops it before its next step: no reminders planned, nothing sent', async () => {
  const { engine } = testEngine(OWNER, { now: () => new Date('2026-12-15T03:00:00.000Z') });
  const steps: string[] = [];
  let signedOut = false;
  engine.sync = async () => void steps.push('sync');
  const order = {
    syncHealth: async () => {
      steps.push('health');
      signedOut = true; // the user signs out while the import runs
    },
    planReminders: async () => void steps.push('reminders'),
  };
  await backgroundRun(engine, order, () => signedOut);
  assert.deepEqual(steps, ['health']);
});

test('sign-out never waits for an import: the halt resolves while the import still runs, which then stops; planning in flight is waited for', async () => {
  const { engine } = testEngine(OWNER, { now: () => new Date('2026-12-15T03:00:00.000Z') });
  engine.sync = async () => {};
  let release!: () => void;
  const importing = new Promise<void>((r) => (release = r));
  let healthSaw: (() => boolean) | null = null;
  const stop = runStop(async () => {});
  const run = backgroundRun(
    engine,
    {
      syncHealth: async (_e, o) => {
        healthSaw = o.stopped;
        await importing;
      },
      planReminders: stop.plan,
    },
    stop.stopped,
  );
  await new Promise((r) => setTimeout(r, 0));
  let halted = false;
  await stop.halt().then(() => (halted = true));
  assert.ok(halted, 'resolved with the import still going');
  assert.equal(healthSaw!(), true, 'the import was handed the stop and sees it');
  release();
  await run;

  // A halt during planning waits for that planning to end.
  let endPlan!: () => void;
  const s2 = runStop(() => new Promise<void>((r) => (endPlan = r)));
  const planning = s2.plan(engine, s2.stopped);
  let done = false;
  const h = s2.halt().then(() => (done = true));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(done, false);
  endPlan();
  await planning;
  await h;
  assert.ok(done);
});
