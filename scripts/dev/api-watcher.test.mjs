// The API's dev process as the one authority on whether the API has ended (ADR 0059, review H1): a
// server replaced on a saved file is not the end, however long its successor takes; a server that ends
// by itself is, at once; so is tsx watch ending.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SERVER_STATE, TSX, apiAuthority, startApiWatcher } from './api-watcher.mjs';
import { SERVER_REPORT_ENV, alive, healthUrl, readJson, readState, waitForApi, writeState } from './health.mjs';

const refused = () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
const ok = { ok: true, status: 200 };

/**
 * The dev process's decision over real files, each server report written as server-state.mjs writes it,
 * and dev's wait over its state. Each turn of dev's wait (500 ms) takes the next step: a report lands
 * (an object), a server dies without one (`{ dies: pid }`), or nothing happens (`null`); then the dev
 * process reads. After the last step /health answers. `phases` is the state each turn left; `notes`,
 * what the dev process said (with `at`, when).
 */
function scenario(steps, { noticeMs } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-authority-'));
  const state = join(dir, 'dev-api.json');
  const report = join(dir, 'dev-server.json');
  const run = randomUUID();
  const notes = [];
  const at = [];
  const phases = [];
  const dead = new Set();
  let t = 0;
  const authority = apiAuthority({ run, state, report, note: (line) => notes.push(line) && at.push(t), now: () => t, isAlive: (pid) => !dead.has(pid), noticeMs });
  let answers = false;
  const left = [...steps];
  const wait = waitForApi('http://x/health', {
    run,
    state,
    now: () => t,
    fetch: async () => (answers ? ok : refused()),
    sleep: async (ms) => {
      t += ms;
      if (left.length === 0) answers = true;
      else {
        const next = left.shift();
        if (next?.dies) dead.add(next.dies);
        else if (next) writeState(report, next);
      }
      authority.serverReported();
      phases.push(readState(state, run).phase);
    },
  });
  return { wait, state, run, notes, at, phases, now: () => t };
}

const quiet = (turns) => Array(turns).fill(null);

test("a file saved during the start: the server's `exited 143` (SIGTERM) and then a new server's `running` is a restart, and dev's wait goes on to the new server's answer", async () => {
  const s = scenario([
    { pid: 11, phase: 'running' },
    { pid: 11, phase: 'exited', code: 143, signal: 'SIGTERM' },
    { pid: 12, phase: 'running' },
  ]);
  assert.deepEqual(await s.wait, { ready: true, afterMs: 2_000 });
  assert.deepEqual(s.phases, ['running', 'gone', 'running', 'running'], 'no server between the two: gone, which is not an end');
  assert.deepEqual(s.notes, []);
});

test('on Windows tsx watch replaces the server without a word (TerminateProcess): its pid is gone, then a new `running` follows, and dev waits for it with no time limit', async () => {
  // A quick one, as usual (the next server reports before its code is compiled): nothing said.
  let s = scenario([{ pid: 11, phase: 'running' }, { dies: 11 }, ...quiet(3), { pid: 12, phase: 'running' }]);
  assert.equal((await s.wait).ready, true);
  assert.deepEqual(s.phases.slice(0, 6), ['running', 'gone', 'gone', 'gone', 'gone', 'running']);
  assert.deepEqual(s.notes, []);
  // One 30 s long (a machine under load): said every 10 s, never taken for the end.
  s = scenario([{ pid: 11, phase: 'running' }, { dies: 11 }, ...quiet(59), { pid: 12, phase: 'running' }]);
  assert.equal((await s.wait).ready, true);
  assert.ok(s.now() >= 30_000, 'the new server took 30 s to report, beyond the old 5 s grace');
  assert.deepEqual(s.at, [11_000, 21_000, 31_000]);
  assert.equal(s.notes[2], 'a new API server (pid 12) is running');
});

test('a server gone without a word and no new one (SIGKILL, an out-of-memory abort, a native crash): the state says it is gone at once, and the dev process says so every 10 s, until a saved file starts the next one', async () => {
  // It dies at 1 s; a file is saved at 26.5 s.
  const s = scenario([{ pid: 11, phase: 'running' }, { dies: 11 }, ...quiet(50), { pid: 12, phase: 'running' }]);
  assert.equal((await s.wait).ready, true);
  // Gone from the turn it died, which dev reads as no end: a restart looks the same until the next server reports.
  assert.deepEqual(s.phases.slice(0, 3), ['running', 'gone', 'gone']);
  assert.equal(s.phases.filter((p) => p === 'gone').length, 51);
  assert.deepEqual(s.at, [11_000, 21_000, 26_500]);
  assert.equal(s.notes[0], 'the API server (pid 11) is gone without a word (killed by force, out of memory, or a native crash) and no new one has started: save a file it imports to start it again, or press Ctrl+C to stop');
  assert.equal(s.notes[1], s.notes[0]);
  assert.equal(s.notes[2], 'a new API server (pid 12) is running');
});

test('the state dev reads while no server runs: which one is gone and why', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-authority-'));
  const state = join(dir, 'dev-api.json');
  const report = join(dir, 'dev-server.json');
  let up = true;
  const authority = apiAuthority({ run: 'r', state, report, isAlive: () => up });
  writeState(report, { pid: 11, phase: 'running' });
  authority.serverReported();
  assert.deepEqual(readState(state, 'r'), { run: 'r', pid: process.pid, phase: 'running' });
  up = false;
  authority.serverReported();
  assert.deepEqual(readState(state, 'r'), { run: 'r', pid: process.pid, phase: 'gone', server: 11, reason: 'vanished' });
  writeState(report, { pid: 11, phase: 'exited', code: 143, signal: 'SIGTERM' });
  authority.serverReported();
  assert.deepEqual(readState(state, 'r'), { run: 'r', pid: process.pid, phase: 'gone', server: 11, reason: 'signal', signal: 'SIGTERM' });
});

test('a real end: a server that exits by itself (exit code 1, no signal) ends the API at once, and dev says so with its code', async () => {
  const s = scenario([
    { pid: 11, phase: 'running' },
    { pid: 11, phase: 'exited', code: 1, signal: null },
  ]);
  const r = await s.wait;
  assert.equal(r.ready, false);
  assert.match(r.why, /^the API server ended \(exit code 1\) before answering \(last: ECONNREFUSED\)$/);
  assert.equal(s.now(), 1_000, 'on the turn after its report');
  assert.deepEqual(readState(s.state, s.run), { run: s.run, pid: process.pid, phase: 'ended', process: 'server', server: 11, code: 1, signal: null });
  assert.match(s.notes.join('\n'), /pid 11\) ended by itself \(exit code 1\)/);
});

test('tsx watch ending is final: no later server report reopens it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-authority-'));
  const state = join(dir, 'dev-api.json');
  const report = join(dir, 'dev-server.json');
  const authority = apiAuthority({ run: 'r', state, report });
  authority.tsxEnded(2, null);
  writeState(report, { pid: 12, phase: 'running' });
  authority.serverReported();
  assert.deepEqual(readState(state, 'r'), { run: 'r', pid: process.pid, phase: 'ended', process: 'tsx watch', code: 2, signal: null });
});

test("tsx watch ending reads the server's last report first: a server that ended by itself just before (within one turn) is blamed, not tsx watch", () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-authority-'));
  const state = join(dir, 'dev-api.json');
  const report = join(dir, 'dev-server.json');
  const authority = apiAuthority({ run: 'r', state, report });
  writeState(report, { pid: 11, phase: 'running' });
  authority.serverReported();
  // The server's exit and tsx watch's, with no turn of the dev process between them.
  writeState(report, { pid: 11, phase: 'exited', code: 1, signal: null });
  authority.tsxEnded(1, null);
  assert.deepEqual(readState(state, 'r'), { run: 'r', pid: process.pid, phase: 'ended', process: 'server', server: 11, code: 1, signal: null });
});

const freePort = () =>
  new Promise((r) => {
    const s = createServer();
    s.listen({ port: 0, host: '127.0.0.1' }, () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });

/** Polls until `what` is true; gives up after 40 s, so a failed test never keeps the run alive. */
/**
 * Saves the server's own file, which tsx watch watches from the start. A file it imports is watched only
 * once the server has told tsx watch of it, which a server killed as it starts may never have done.
 */
const touch = (file) => utimesSync(file, new Date(), new Date());

const until = async (what, ms = 50) => {
  const end = Date.now() + 40_000;
  for (;;) {
    const v = what();
    if (v) return v;
    if (Date.now() > end) throw new Error(`not within 40 s: ${what}`);
    await new Promise((r) => setTimeout(r, ms));
  }
};

test('real tsx watch: a file saved while the server is still starting restarts it, dev waits on to the new server, and tsx watch ending ends it', { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-watch-'));
  const port = await freePort();
  const marker = join(dir, 'imported');
  const step = join(dir, 'step.mjs');
  // The first server never listens (a cold start still compiling); once step.mjs is saved, tsx watch
  // replaces it and the next one listens. It marks when it has imported step.mjs, so the save lands
  // after tsx watch knows the file.
  writeFileSync(step, 'export const listen = false;\n');
  writeFileSync(
    join(dir, 'server.mjs'),
    `import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { listen } from './step.mjs';
writeFileSync(${JSON.stringify(marker)}, String(process.pid));
if (listen) createServer((q, s) => s.end('ok')).listen(${port}, '127.0.0.1');
else setInterval(() => {}, 60_000);
`,
  );
  const run = randomUUID();
  const state = join(dir, 'dev-api.json');
  const report = join(dir, 'dev-server.json');
  const output = [];
  const sink = { write: (b) => output.push(String(b)) };
  const api = startApiWatcher({ cwd: dir, args: ['server.mjs'], run, log: join(dir, 'dev.log'), state, report, out: sink, err: sink });
  t.after(async () => {
    api.stopper.terminate();
    await api.ended;
  });

  const first = Number(await until(() => existsSync(marker) && readFileSync(marker, 'utf8')));
  // Saved until tsx watch has replaced the first server (its file watch may still be settling).
  const save = setInterval(() => {
    if (readJson(report)?.pid !== first) clearInterval(save);
    else writeFileSync(step, `export const listen = true; // ${Date.now()}\n`);
  }, 1_000); // slower than a server's start, which each save restarts
  t.after(() => clearInterval(save));
  const r = await waitForApi(healthUrl({ port, host: '127.0.0.1' }), { run, state, intervalMs: 100, stopped: () => api.child.exitCode !== null });
  assert.equal(r.ready, true, r.why);
  assert.notEqual(readJson(report).pid, first, 'a new server answered');
  // On the dev process's next turn (every 200 ms) after the new server's report.
  await until(() => readState(state, run).phase === 'running');
  assert.match(output.join(''), /Restarting/, "tsx watch's own lines come through");

  api.stopper.terminate();
  await api.ended;
  const end = readState(state, run);
  assert.equal(end.phase, 'ended');
  assert.equal(end.process, 'tsx watch');
});

test('real tsx watch: a server killed by force (it writes nothing) reads as gone, said in the API\'s output, and a saved file brings the next one, which dev waits on to its answer', { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-killed-'));
  const port = await freePort();
  const marker = join(dir, 'imported');
  const step = join(dir, 'step.mjs');
  writeFileSync(step, 'export const listen = false;\n');
  writeFileSync(
    join(dir, 'server.mjs'),
    `import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { listen } from './step.mjs';
writeFileSync(${JSON.stringify(marker)}, String(process.pid));
if (listen) createServer((q, s) => s.end('ok')).listen(${port}, '127.0.0.1');
else setInterval(() => {}, 60_000);
`,
  );
  const run = randomUUID();
  const state = join(dir, 'dev-api.json');
  const output = [];
  const sink = { write: (b) => output.push(String(b)) };
  const api = startApiWatcher({ cwd: dir, args: ['server.mjs'], run, log: join(dir, 'dev.log'), state, out: sink, err: sink, noticeMs: 300 });
  t.after(async () => {
    api.stopper.terminate();
    await api.closed;
  });
  const first = Number(await until(() => existsSync(marker) && readFileSync(marker, 'utf8')));
  // Its report says `running`; SIGKILL (TerminateProcess on Windows) lets it write nothing more.
  await until(() => readJson(api.report)?.pid === first);
  process.kill(first, 'SIGKILL');
  assert.deepEqual(await until(() => (readState(state, run)?.phase === 'gone' ? readState(state, run) : null)), { run, pid: process.pid, phase: 'gone', server: first, reason: 'vanished' });
  await until(() => output.join('').includes(`[dev] the API server (pid ${first}) is gone without a word`));
  assert.deepEqual(readJson(api.report), { pid: first, phase: 'running' }, 'its report still says running');

  // Saved until tsx watch has started the next one.
  const save = setInterval(() => {
    if (readJson(api.report)?.pid !== first) clearInterval(save);
    else {
      writeFileSync(step, `export const listen = true; // ${Date.now()}\n`);
      touch(join(dir, 'server.mjs'));
    }
  }, 1_000);
  t.after(() => clearInterval(save));
  const r = await waitForApi(healthUrl({ port, host: '127.0.0.1' }), { run, state, intervalMs: 100, stopped: () => api.child.exitCode !== null });
  assert.equal(r.ready, true, r.why);
  await until(() => readState(state, run).phase === 'running');
  // Said just after the state is written, so it is waited for, not read at once. Of the first new server: a save that
  // crossed its start may have brought another since.
  await until(() => output.join('').match(/\[dev\] a new API server \(pid (\d+)\) is running/));
});

test("each API dev process has its own server report: a server orphaned by an earlier run (its tsx watch killed by force) that ends later is not this run's server", { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-orphan-'));
  const go = join(dir, 'go');
  const orphanPid = join(dir, 'orphan-pid');
  const started = join(dir, 'started');
  // The earlier run's server lives on after its tsx watch, until told to end by itself (exit code 1).
  writeFileSync(
    join(dir, 'orphan.mjs'),
    `import { existsSync, writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(orphanPid)}, String(process.pid));
setInterval(() => { if (existsSync(${JSON.stringify(go)})) process.exit(1); }, 20);
`,
  );
  writeFileSync(join(dir, 'server.mjs'), `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(started)}, '');\nsetInterval(() => {}, 60_000);\n`);
  const sink = { write: () => {} };
  // Both with the report where the dev process puts it by default.
  const earlier = startApiWatcher({ cwd: dir, args: ['orphan.mjs'], run: 'earlier', log: join(dir, 'earlier.log'), state: join(dir, 'earlier.json'), out: sink, err: sink });
  t.after(() => writeFileSync(go, ''));
  // Its report is written before its own code runs (server-state.mjs is loaded with --import).
  await until(() => existsSync(orphanPid));
  earlier.child.kill('SIGKILL');
  await earlier.ended;

  const run = randomUUID();
  const state = join(dir, 'dev-api.json');
  const api = startApiWatcher({ cwd: dir, args: ['server.mjs'], run, log: join(dir, 'dev.log'), state, out: sink, err: sink, intervalMs: 50 });
  t.after(async () => {
    api.stopper.terminate();
    await api.closed;
  });
  await until(() => existsSync(started));
  writeFileSync(go, '');
  await earlier.closed;
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(readState(state, run), { run, pid: process.pid, phase: 'running' });
});

/** `promise`, or a failure naming `what` after `ms` (a hang fails the test instead of outlasting it). */
const within = (ms, what, promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: not within ${ms} ms`)), ms).unref())]);

test('tsx watch after its server is killed by a signal (SIGKILL, an out-of-memory abort, a native crash): a saved file starts the next server, and SIGTERM still ends tsx watch (tsx 4.23.15 did neither: it waited for that server\'s exit again)', { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-tsx-killed-'));
  const marker = join(dir, 'pid');
  const step = join(dir, 'step.mjs');
  writeFileSync(step, 'export const n = 1;\n');
  writeFileSync(join(dir, 'server.mjs'), `import { writeFileSync } from 'node:fs';\nimport { n } from './step.mjs';\nwriteFileSync(${JSON.stringify(marker)}, String(process.pid));\nsetInterval(() => {}, 60_000);\n`);
  const watch = spawn(process.execPath, [TSX, 'watch', 'server.mjs'], { cwd: dir, stdio: 'ignore' });
  const exited = new Promise((r) => watch.on('exit', (code, signal) => r({ code, signal })));
  t.after(() => watch.exitCode === null && watch.signalCode === null && watch.kill('SIGKILL'));
  const first = Number(await within(20_000, 'the first server', until(() => existsSync(marker) && readFileSync(marker, 'utf8'))));
  process.kill(first, 'SIGKILL');
  await until(() => !alive(first));
  // Saved again every 3 s until a new server runs (tsx watch's file watch may still be settling), not
  // faster: each save restarts the server, so on a busy machine it would never get to run.
  const saveOnce = () => touch(join(dir, 'server.mjs'));
  saveOnce();
  const save = setInterval(saveOnce, 3_000);
  t.after(() => clearInterval(save));
  const next = Number(await within(30_000, 'a new server after a save', until(() => Number(readFileSync(marker, 'utf8')) !== first && readFileSync(marker, 'utf8'))));
  clearInterval(save);
  assert.ok(alive(next));
  process.kill(next, 'SIGKILL');
  await until(() => !alive(next));
  watch.kill('SIGTERM');
  assert.deepEqual(await within(10_000, 'tsx watch ending on SIGTERM', exited), { code: 143, signal: null });
});

/** A server run by real tsx with server-state.mjs loaded, as tsx watch runs each one; resolves its report once tsx has exited. */
async function serverUnderTsx(source, end) {
  const dir = mkdtempSync(join(tmpdir(), 'swole-server-state-'));
  const report = join(dir, 'report.json');
  writeFileSync(join(dir, 'server.mjs'), source);
  const tsx = spawn(process.execPath, [TSX, `--import=${SERVER_STATE}`, 'server.mjs'], { cwd: dir, stdio: 'ignore', env: { ...process.env, [SERVER_REPORT_ENV]: report } });
  const exited = new Promise((r) => tsx.on('exit', r));
  const { pid } = await until(() => readJson(report));
  await end(pid);
  await exited;
  return { pid, report: readJson(report) };
}

test("server-state.mjs under real tsx: tsx watch's SIGTERM is reported as a signal (exit code 143), an exit of the server's own as none", { timeout: 30_000 }, async () => {
  // tsx's preflight sets its SIGTERM handler once it has connected to tsx's pipe, which happens a moment
  // after the server starts: a SIGTERM before that ends the server without a word (its report stays
  // `running`, and the dev process reads it as gone, as for a kill by force). So the kill waits for it.
  const killed = await serverUnderTsx('setInterval(() => {}, 60_000);\n', async (pid) => {
    await new Promise((r) => setTimeout(r, 500));
    process.kill(pid, 'SIGTERM');
  });
  // On Windows a kill is TerminateProcess: the server writes nothing, and its report stays `running`.
  assert.deepEqual(killed.report, process.platform === 'win32' ? { pid: killed.pid, phase: 'running' } : { pid: killed.pid, phase: 'exited', code: 143, signal: 'SIGTERM' });
  const own = await serverUnderTsx('setTimeout(() => process.exit(1), 200);\n', () => {});
  assert.deepEqual(own.report, { pid: own.pid, phase: 'exited', code: 1, signal: null });
});

test("output that arrives after tsx watch has exited still reaches the log: it is closed once the child's output has closed, not on its exit", { timeout: 30_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-late-'));
  const marker = join(dir, 'started');
  // The server starts a process that shares tsx watch's output and writes to it once tsx watch is gone;
  // the server itself ends when tsx watch does.
  const late = "const p = Number(process.argv[1]); const t = setInterval(() => { try { process.kill(p, 0); } catch { clearInterval(t); process.stdout.write('a late line\\n'); } }, 20);";
  writeFileSync(
    join(dir, 'server.mjs'),
    `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const watcher = process.ppid;
spawn(process.execPath, ['-e', ${JSON.stringify(late)}, String(watcher)], { stdio: 'inherit' });
const t = setInterval(() => { try { process.kill(watcher, 0); } catch { clearInterval(t); process.exit(0); } }, 20);
writeFileSync(${JSON.stringify(marker)}, '');
`,
  );
  const log = join(dir, 'dev.log');
  const output = [];
  const sink = { write: (b) => output.push(String(b)) };
  const api = startApiWatcher({ cwd: dir, args: ['server.mjs'], run: 'r', log, state: join(dir, 'dev-api.json'), report: join(dir, 'dev-server.json'), out: sink, err: sink });
  await until(() => existsSync(marker));
  // tsx watch alone, as a stop by force ends it: the server and its child still hold its output.
  api.child.kill('SIGKILL');
  await api.ended;
  await api.closed;
  assert.match(output.join(''), /a late line/);
  assert.match(readFileSync(log, 'utf8'), /tsx watch ended \(SIGKILL\)[\s\S]*a late line/);
});
