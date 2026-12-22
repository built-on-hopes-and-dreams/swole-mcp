// The background task's run and the one-owner-per-file rule (ADR 0058): a run takes a lease from the
// user data host, so it shares the screens' open files when they are up and otherwise opens them for
// itself, closed a turn after it ends unless the screens took them up meanwhile; a sign-out halts it
// through its lease. The run logs today's automatic stacks once, imports, re-plans reminders and
// syncs, in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { testEngine } from '../../../test/node-sqlite';
import { phoneKit, settle } from '../../../test/phone-kit';
import type { Engine } from '../../data/engine';
import { backgroundRun, backgroundRunFor, runStop } from './run';

const OWNER = '00000000-0000-4000-8000-00000000bb01';
const FILE = `user-${OWNER}.rel.db`;
const opens = (log: string[]) => log.filter((l) => l.startsWith(`open ${FILE}`)).length;

test('a background run with no screens up opens the user’s data for itself and closes it after', async () => {
  const k = phoneKit();
  let used: Engine | null = null;
  await backgroundRunFor(k.userData, OWNER, { syncHealth: async (e) => void (used = e) }, runStop(async () => {}), () => OWNER);
  assert.ok(used);
  await settle();
  assert.equal(k.userData.state(OWNER), 'closed');
  assert.deepEqual(k.files.open(), []);
  assert.ok(k.files.log.indexOf('stop engine 0') < k.files.log.indexOf(`close ${FILE}`));
});

test('a background run while the screens are up uses their engine: no second open of the file, and it stays open after', async () => {
  const k = phoneKit();
  const screens = k.userData.acquire(OWNER, { name: 'screens' });
  const { engine } = await screens.ready;
  let used: Engine | null = null;
  await backgroundRunFor(k.userData, OWNER, { syncHealth: async (e) => void (used = e) }, runStop(async () => {}), () => OWNER);
  assert.equal(used, engine);
  await settle();
  assert.equal(k.userData.state(OWNER), 'open');
  assert.equal(opens(k.files.log), 1);
  screens.release();
  await settle();
});

test('the screens coming up while a run works take its open files, so the run’s end does not close them', async () => {
  const k = phoneKit();
  let screens: ReturnType<typeof k.userData.acquire> | null = null;
  await backgroundRunFor(
    k.userData,
    OWNER,
    {
      syncHealth: async (e) => {
        screens = k.userData.acquire(OWNER, { name: 'screens' }); // the user opens the app mid-run
        assert.equal((await screens.ready).engine, e);
      },
    },
    runStop(async () => {}),
    () => OWNER,
  );
  await settle();
  assert.equal(k.userData.state(OWNER), 'open', 'the screens hold it');
  assert.equal(opens(k.files.log), 1);
  screens!.release();
  await settle();
  assert.equal(k.userData.state(OWNER), 'closed');
});

test('signing out mid-run halts the run through its lease: it stops before its next step and the data closes', async () => {
  const k = phoneKit();
  const steps: string[] = [];
  let ending: Promise<void> | null = null;
  await backgroundRunFor(
    k.userData,
    OWNER,
    {
      syncHealth: async () => {
        steps.push('health');
        ending = k.userData.end(OWNER); // the sign-out: it waits for this run's lease, so not awaited here
        await settle(1); // the host halts the run's lease
      },
    },
    runStop(async () => void steps.push('reminders')),
    () => OWNER,
  );
  await ending;
  assert.deepEqual(steps, ['health']);
  assert.equal(k.userData.state(OWNER), 'closed');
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
