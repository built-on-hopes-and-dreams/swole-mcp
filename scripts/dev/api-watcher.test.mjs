// The API's dev process as the one authority on whether the API has ended (ADR 0059, review H1): a
// server replaced on a saved file is not the end, however long its successor takes; a server that ends
// by itself is, at once; so is tsx watch ending.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SERVER_STATE, TSX, apiAuthority, startApiWatcher } from './api-watcher.mjs';
import { SERVER_REPORT_ENV, alive, healthUrl, readJson, readState, waitForApi, writeState } from './health.mjs';

const refused = () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
const ok = { ok: true, status: 200 };

/** The dev process's decision over real files, each server report written as server-state.mjs writes it, and dev's wait over its state. */
function scenario(reports) {
  const dir = mkdtempSync(join(tmpdir(), 'swole-api-authority-'));
  const state = join(dir, 'dev-api.json');
  const report = join(dir, 'dev-server.json');
  const run = randomUUID();
  const notes = [];
  const authority = apiAuthority({ run, state, report, note: (line) => notes.push(line) });
  let t = 0;
  let answers = false;
  const steps = [...reports];
  const wait = waitForApi('http://x/health', {
    run,
    state,
    now: () => t,
    fetch: async () => (answers ? ok : refused()),
    // Each turn: the next report lands, and the dev process reads it; after the last, /health answers.
    sleep: async (ms) => {
      t += ms;
      const next = steps.shift();
      if (next) writeState(report, next);
      else answers = true;
      authority.serverReported();
    },
  });
  return { wait, state, run, notes, now: () => t };
}

test("a file saved during the start: the server's `exited 143` (SIGTERM) and then a new server's `running` is a restart, and dev's wait goes on to the new server's answer", async () => {
  const s = scenario([
    { pid: 11, phase: 'running' },
    { pid: 11, phase: 'exited', code: 143, signal: 'SIGTERM' },
    { pid: 12, phase: 'running' },
  ]);
  assert.deepEqual(await s.wait, { ready: true, afterMs: 2_000 });
  assert.equal(readState(s.state, s.run).phase, 'running');
  assert.deepEqual(s.notes, []);
});

test('on Windows tsx watch replaces the server without a word (TerminateProcess): a new `running` for the same run, with no time limit before it', async () => {
  const s = scenario([{ pid: 11, phase: 'running' }, ...Array(60).fill({ pid: 11, phase: 'running' }), { pid: 12, phase: 'running' }]);
  assert.equal((await s.wait).ready, true);
  assert.ok(s.now() >= 30_000, 'the new server took 30 s to report, beyond the old 5 s grace');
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

const until = async (what, ms = 50) => {
  for (;;) {
    const v = what();
    if (v) return v;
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
  }, 300);
  t.after(() => clearInterval(save));
  const r = await waitForApi(healthUrl({ port, host: '127.0.0.1' }), { run, state, intervalMs: 100, stopped: () => api.child.exitCode !== null });
  assert.equal(r.ready, true, r.why);
  assert.notEqual(readJson(report).pid, first, 'a new server answered');
  assert.equal(readState(state, run).phase, 'running');
  assert.match(output.join(''), /Restarting/, "tsx watch's own lines come through");

  api.stopper.terminate();
  await api.ended;
  const end = readState(state, run);
  assert.equal(end.phase, 'ended');
  assert.equal(end.process, 'tsx watch');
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
  // Saved until a new server runs (tsx watch's file watch may still be settling).
  const save = setInterval(() => writeFileSync(step, `export const n = ${Date.now()};\n`), 300);
  t.after(() => clearInterval(save));
  const next = Number(await within(15_000, 'a new server after a save', until(() => Number(readFileSync(marker, 'utf8')) !== first && readFileSync(marker, 'utf8'))));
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
