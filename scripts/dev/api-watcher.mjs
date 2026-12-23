// The API's dev process (scripts/dev/api.mjs runs it for apps/api `npm run dev`): tsx watch over the
// API's server, its output shown as is and also kept in a log (apps/api/.turbo/dev.log, started afresh
// each run), so `npm run dev` can say why the API isn't answering: turbo's terminal UI keeps a task's
// output only on screen, and clears it on exit. Each chunk is written to the log at once (writeSync),
// so a stop by force loses none of it.
//
// It is also the one authority on whether the API has ended (ADR 0059), and the only writer of the
// state dev reads (health.mjs API_STATE). It is tsx watch's parent, so it knows exactly when tsx watch
// ends; and each server tsx watch starts reports to it how that server is (server-state.mjs, loaded
// with --import, writing the report file this process names: its own, never an earlier one's), and
// whether its pid is alive. A server tsx watch replaces on a saved file ends by SIGTERM (or, on
// Windows, without a word) and the next one follows; that is not the end, however long the next one
// takes to start. A server that ends by itself (a crash, a taken port, a bad .env) is the end: tsx watch
// starts no other until a file is saved. A server gone without a word (killed by force, out of memory,
// a native crash) looks like a restart until the next one reports, so it is not taken for the end;
// the dev process says, in the API's output, that it is gone, every GONE_NOTICE_MS while no new one runs.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { API_DIR, API_STATE, SERVER_REPORT_ENV, alive, readJson, serverReportPath, writeState } from './health.mjs';
import { processStopper } from './processes.mjs';

// The API's own tsx, whatever directory it runs in.
const tsxPackage = createRequire(join(API_DIR, 'package.json')).resolve('tsx/package.json');
const { bin } = JSON.parse(readFileSync(tsxPackage, 'utf8'));
export const TSX = join(dirname(tsxPackage), typeof bin === 'string' ? bin : bin.tsx);
// --import takes a URL (a bare Windows path, C:\…, reads as a URL scheme).
export const SERVER_STATE = new URL('./server-state.mjs', import.meta.url).href;

/**
 * How long a server may be gone with no new one before the dev process says so, and how often it says
 * it again while that lasts. A server tsx watch replaces is followed by the next one's report well
 * inside this (server-state.mjs writes it as the new process starts, before any of the API's code is
 * compiled); one gone with no successor is said within it, and again until a saved file starts the next.
 */
export const GONE_NOTICE_MS = 10_000;

/**
 * The decision, apart from the processes: `serverReported()` reads the server's report and publishes
 * the API's state; `tsxEnded(code, signal)` publishes that the API has ended, for good, blaming the
 * server if its last report says it ended by itself first. Each change of state is written once to
 * `state` (tagged with `run` and this process's pid). The states:
 * - `running`: tsx watch is alive and its server is starting or running (alive, by `isAlive`).
 * - `gone` (`server`, `reason`): no server runs, and tsx watch will start the next one, or has. The
 *   last one ended by a signal (`reason: 'signal'`, `signal`: tsx watch replacing it, a stop, a kill
 *   from outside), or is gone without a word (`reason: 'vanished'`: its report still says running but
 *   its pid is gone: killed by force, out of memory, a native crash, or, on Windows, tsx watch's own
 *   replacement, which is TerminateProcess). It is not the end: a restart looks exactly like this until
 *   the next server reports, however long that takes. So nothing ends on it; instead, once it has lasted
 *   `noticeMs`, `note` says so, and again every `noticeMs`, and says when a new server runs.
 * - `ended` (`process: 'server'`): the server exited by itself (a crash, a taken port, a bad .env):
 *   tsx watch starts no other until a file is saved. (`process: 'tsx watch'`): tsx watch exited.
 * `note` also hears why a server's end is the API's.
 */
export function apiAuthority({ run, state, report, note = () => {}, now = Date.now, isAlive = alive, noticeMs = GONE_NOTICE_MS }) {
  let written = null;
  let final = false;
  // While no server runs: when the next notice is due, and whether one was given.
  let gone = null;
  const publish = (s) => {
    const next = { run, pid: process.pid, ...s };
    if (JSON.stringify(next) === JSON.stringify(written)) return false;
    writeState(state, next);
    written = next;
    return true;
  };
  publish({ phase: 'running' });
  const serverReported = () => {
    const r = readJson(report);
    // None yet (tsx watch is starting the first server), or caught mid-write: read again on the next turn.
    if (!r) return;
    if (r.phase === 'exited' && r.signal === null) {
      gone = null;
      if (publish({ phase: 'ended', process: 'server', server: r.pid, code: r.code, signal: null })) note(`the API server (pid ${r.pid}) ended by itself (exit code ${r.code}); tsx watch starts it again when a file is saved`);
      return;
    }
    if (r.phase === 'exited' || !isAlive(r.pid)) {
      const why = r.phase === 'exited' ? { reason: 'signal', signal: r.signal } : { reason: 'vanished' };
      publish({ phase: 'gone', server: r.pid, ...why });
      if (gone?.server !== r.pid) gone = { server: r.pid, due: now() + noticeMs, said: false };
      if (now() >= gone.due) {
        note(`the API server (pid ${r.pid}) ${why.reason === 'signal' ? `ended by ${r.signal}` : 'is gone without a word (killed by force, out of memory, or a native crash)'} and no new one has started: save a file it imports to start it again, or press Ctrl+C to stop`);
        gone.due = now() + noticeMs;
        gone.said = true;
      }
      return;
    }
    // Running, alive: the first, or the next after a restart.
    if (gone?.said) note(`a new API server (pid ${r.pid}) is running`);
    gone = null;
    publish({ phase: 'running' });
  };
  return {
    serverReported() {
      if (!final) serverReported();
    },
    tsxEnded(code, signal) {
      if (final) return;
      // The server's last report first: a server that ended by itself just before tsx watch did, within
      // one turn, is the cause, and stays the state dev reads.
      serverReported();
      final = true;
      if (written.phase !== 'ended') publish({ phase: 'ended', process: 'tsx watch', code, signal });
    },
  };
}

/**
 * Starts tsx watch over `args` (node's flags and the server's entry) in `cwd`, with server-state.mjs
 * loaded into each server, and decides from the server's reports (read every `intervalMs`) and tsx
 * watch's exit. `report` is where its servers report (by default this process's own file, health.mjs
 * serverReportPath). Returns the child, a stopper for its tree, `ended` (resolves with tsx watch's
 * `{ code, signal }` on its exit), `closed` (resolves once its output has closed, and the log and the
 * report file with it) and `report`.
 */
export function startApiWatcher({ cwd, args, run, log: logPath, state = API_STATE, report = serverReportPath(randomUUID()), env = process.env, out = process.stdout, err = process.stderr, intervalMs = 200, noticeMs = GONE_NOTICE_MS }) {
  mkdirSync(dirname(logPath), { recursive: true });
  const log = openSync(logPath, 'w');
  // What the dev process says is shown with the API's output (turbo's API pane, where dev's own terminal
  // belongs to turbo's UI) and kept in its log.
  const say = (line) => {
    const text = `\n[dev] ${line}\n`;
    out.write(text);
    writeSync(log, text);
  };
  const authority = apiAuthority({ run, state, report, note: say, noticeMs });
  // node runs tsx's own entry: no shell or npx between, so a stop reaches it on every platform. No
  // stdin: tsx watch reads it for a Return-key rerun, which would make it a second reader of the
  // console beside turbo's UI (keys split between them); a saved file reruns it.
  const child = spawn(process.execPath, [TSX, 'watch', `--import=${SERVER_STATE}`, ...args], {
    cwd,
    env: { ...env, [SERVER_REPORT_ENV]: report },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (b) => {
    out.write(b);
    writeSync(log, b);
  });
  child.stderr.on('data', (b) => {
    err.write(b);
    writeSync(log, b);
  });
  const reading = setInterval(() => authority.serverReported(), intervalMs);
  // tsx runs the server as a child of its own: a stop ends both (scripts/dev/processes.mjs; on Windows
  // killing tsx's CLI alone leaves the server holding the port). Ctrl+C is passed on as SIGINT elsewhere;
  // on Windows the console reaches them itself, and the tree is ended if they don't exit in time.
  const stopper = processStopper(child, { interruptSignal: 'SIGINT' });
  const ended = new Promise((resolve) => {
    child.on('exit', (code, signal) => {
      clearInterval(reading);
      writeSync(log, `\n[dev] tsx watch ended (${signal ?? `exit code ${code}`})\n`);
      authority.tsxEnded(code, signal);
      resolve({ code, signal });
    });
  });
  // Output can still arrive after tsx watch's exit: what it wrote last, and whatever its server (or a
  // process the server started) writes while it outlives tsx watch on the same pipes. The log is closed
  // only once all of it has (`close` always follows `exit`).
  const closed = new Promise((resolve) => {
    child.on('close', () => {
      closeSync(log);
      rmSync(report, { force: true });
      resolve();
    });
  });
  return { child, stopper, ended, closed, report };
}
