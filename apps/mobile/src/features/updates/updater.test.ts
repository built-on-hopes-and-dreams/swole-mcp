// When an update shows, when it holds the app, and when the app is left alone (ADR 0085).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYNC_PROTOCOL, appReleaseSchema, type AppRelease } from '@swole/shared';
import { createInstaller } from './installer';
import { LOOK_AGAIN_MS, LOOK_AGAIN_SOON_MS, barOf, createUpdater, heldBy, offerOf } from './updater';
import { WHATS_NEW, byDay, newIn } from './whatsNew';
import { actionOf, barWords, stateWords } from './words';

const release = (build: number, protocol = SYNC_PROTOCOL): AppRelease =>
  appReleaseSchema.parse({
    platform: 'android', build, version: '1.0.0', protocol, publishedAt: '2026-12-27T10:00:00.000Z',
    apk: { url: `https://example.test/swole-${build}.apk`, size: 120_400_000, sha256: 'a'.repeat(64) },
    whatsNew: [{ id: 9, date: '2026-12-27', items: ['Something new'] }],
  });
const ready = { downloading: false, progress: 1, ready: true };
const getting = { downloading: true, progress: 0.4, ready: false };

function app(o: { code?: () => Promise<void>; release?: () => Promise<AppRelease | null> } = {}) {
  let now = 1_000_000;
  let looks = 0;
  const u = createUpdater({ build: 12, now: () => now, fetchCode: async () => (looks++, o.code?.()), fetchRelease: o.release ?? (async () => null) });
  return { u, looks: () => looks, later: (ms: number) => void (now += ms) };
}
const held = (a: ReturnType<typeof app>) => heldBy(a.u.getState(), SYNC_PROTOCOL)?.kind ?? null;

test('a downloaded update shows a bar with Restart; closed, it stays away; during a workout nothing shows and it comes after', () => {
  const a = app();
  assert.equal(barOf(a.u.getState()), null);
  a.u.setCode(getting);
  assert.deepEqual(barOf(a.u.getState()), { kind: 'downloading', progress: 0.4 });
  a.u.setCode(ready);
  a.u.setWorkout(true);
  assert.equal(barOf(a.u.getState()), null);
  assert.deepEqual(actionOf(offerOf(a.u.getState()), true), { label: 'After this workout', off: true });
  a.u.setWorkout(false);
  assert.equal(barWords(barOf(a.u.getState())!).button, 'Restart');
  a.u.close('restart');
  assert.equal(barOf(a.u.getState()), null);
  assert.equal(offerOf(a.u.getState())?.kind, 'restart', 'App updates still has it');
});

test('only a newer build is offered; closing one build does not hide the next', async () => {
  let latest: AppRelease | null = release(12);
  const a = app({ release: async () => latest });
  await a.u.look();
  assert.equal(offerOf(a.u.getState()), null, 'this build');
  latest = release(13);
  await a.u.look();
  assert.equal(barOf(a.u.getState())?.kind, 'install');
  a.u.close('build-13');
  assert.equal(barOf(a.u.getState()), null);
  latest = release(14);
  await a.u.look();
  assert.equal(barOf(a.u.getState())?.kind, 'install');
});

test('too old for the server: held only once an update that helps can be had, and never during a workout', async () => {
  let latest: AppRelease | null = null;
  const a = app({ release: async () => latest });
  a.u.setOutdated();
  await a.u.look();
  assert.equal(held(a), null, 'nothing to get yet: the app goes on');
  latest = release(13);
  await a.u.look();
  assert.equal(held(a), null, 'a new build that speaks the same protocol would not help');
  latest = release(14, SYNC_PROTOCOL + 1);
  await a.u.look();
  assert.equal(held(a), 'install');
  a.u.setStuck(14);
  assert.equal(held(a), null, 'it will not install here: the app goes on');
  a.u.setStuck(null);
  a.u.setOnline(false);
  assert.equal(held(a), null, 'offline there is no way to get it');
  a.u.setCode(ready);
  assert.equal(held(a), 'restart', 'a downloaded one needs no connection');
  a.u.setWorkout(true);
  assert.equal(held(a), null);
});

test('a server or a connection in trouble holds nobody: without its 426 the app goes on, whatever updates there are', async () => {
  const a = app({ code: async () => Promise.reject(new Error('no answer')), release: async () => Promise.reject(new Error('no answer')) });
  a.u.setCode(ready);
  await a.u.look();
  assert.equal(held(a), null);
  assert.equal(a.u.getState().checkFailed, true);
  assert.equal(a.u.getState().checkedAt, null);
  assert.equal(stateWords(null, a.u.getState()), "Couldn't look for updates");
});

test('a failed look keeps the build that was known', async () => {
  let fail = false;
  const a = app({ release: async () => (fail ? Promise.reject(new Error('gone')) : release(13)) });
  await a.u.look();
  fail = true;
  await a.u.look();
  assert.equal(offerOf(a.u.getState())?.kind, 'install');
});

test('looks: at once the first time, then after a while; an outdated app looks at once and every minute; two at once are one', async () => {
  const a = app();
  await Promise.all([a.u.look(), a.u.look()]);
  assert.equal(a.looks(), 1);
  await a.u.lookIfDue();
  assert.equal(a.looks(), 1);
  a.later(LOOK_AGAIN_MS);
  await a.u.lookIfDue();
  assert.equal(a.looks(), 2);
  a.u.setOutdated();
  a.u.setOutdated();
  await a.u.look();
  assert.equal(a.looks(), 3, 'both and this one joined');
  a.later(LOOK_AGAIN_SOON_MS);
  await a.u.lookIfDue();
  assert.equal(a.looks(), 4);
});

test('a look that failed is made up for once the phone is back online, and otherwise tried again soon', async () => {
  let fail = true;
  const a = app({ code: async () => (fail ? Promise.reject(new Error('offline')) : undefined) });
  await a.u.lookIfDue();
  await a.u.setOnline(false);
  a.later(LOOK_AGAIN_MS);
  await a.u.lookIfDue();
  assert.equal(a.looks(), 1, 'no connection, no look');
  await a.u.setOnline(true);
  assert.equal(a.looks(), 2);
  a.later(LOOK_AGAIN_SOON_MS);
  fail = false;
  await a.u.lookIfDue();
  assert.equal(a.looks(), 3);
  assert.equal(a.u.getState().checkFailed, false);
});

test('after an update the bar says so until it is seen, and gives way to the next offer', () => {
  const a = app();
  a.u.setUpdated(true);
  assert.equal(barOf(a.u.getState())?.kind, 'updated');
  a.u.setCode(ready);
  assert.equal(barOf(a.u.getState())?.kind, 'restart');
});

test('what is new: valid, newest first, and a release shows only what this app lacks', () => {
  assert.ok(WHATS_NEW.length > 0);
  const top = WHATS_NEW[0]!;
  assert.deepEqual(newIn([{ ...top, id: top.id + 2 }, { ...top, id: top.id + 1 }, top]).map((e) => e.id), [top.id + 2, top.id + 1]);
  const on = (id: number, date: string) => ({ id, date, items: [`Item ${id}`] });
  assert.deepEqual(byDay([on(3, '2026-12-28'), on(2, '2026-12-27'), on(1, '2026-12-27')]).map((e) => e.items), [['Item 3'], ['Item 2', 'Item 1']]);
});

test('a download that can not be had says why: no room, or a connection lost', async () => {
  const says = async (e: Error) => {
    const i = createInstaller({ inFront: async () => {}, stuck: () => {}, download: async () => Promise.reject(e), install: async () => {}, clear: async () => {}, busy: () => false });
    await i.start(release(14));
    const s = i.getState();
    return s.step === 'failed' ? s.why : s.step;
  };
  assert.match(await says(Object.assign(new Error('full'), { code: 'ERR_NO_ROOM' })), /not enough free space/);
  assert.match(await says(new Error('reset')), /Check your connection/);
});

test('installing: the button follows the download, a workout holds it back, and a No to Android is not a failure', async () => {
  let busy = false;
  let answer: { code: string } | null = null;
  const cleared: string[] = [];
  const done: string[] = [];
  let stuck: number | null = null;
  const i = createInstaller({
    inFront: async () => {},
    stuck: (b) => void (stuck = b),
    download: async (r, p) => (p(0.4), assert.equal(actionOf({ kind: 'install', release: r }, false, i.getState()).label, 'Downloading, 40%'), `/swole-${r.build}.apk`),
    install: async (path) => {
      if (answer) throw answer;
      done.push(path);
    },
    clear: async () => void cleared.push('cleared'),
    busy: () => busy,
  });
  const label = () => actionOf({ kind: 'install', release: release(13) }, busy, i.getState()).label;
  assert.equal(label(), 'Install, 120 MB');
  busy = true;
  await i.start(release(13));
  assert.deepEqual(done, []);
  assert.equal(label(), 'After this workout');
  busy = false;
  answer = { code: 'ERR_CANCELLED' };
  await i.start(release(13));
  assert.equal(label(), 'Install, 120 MB');
  answer = { code: 'ERR_DAMAGED' };
  await i.start(release(13));
  assert.equal(label(), 'Try again');
  assert.equal(stuck, 13);
  assert.deepEqual(cleared, ['cleared']);
  answer = null;
  await i.start(release(13));
  assert.deepEqual(done, ['/swole-13.apk']);
  assert.equal(stuck, null);
});
