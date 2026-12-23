// The API's dev process (scripts/dev/api.mjs runs it for apps/api `npm run dev`): tsx watch over the
// API's server, its output shown as is and also kept in a log (apps/api/.turbo/dev.log, started afresh
// each run), so `npm run dev` can say why the API isn't answering: turbo's terminal UI keeps a task's
// output only on screen, and clears it on exit. Each chunk is written to the log at once (writeSync),
// so a stop by force loses none of it.
//
// It is also the one authority on whether the API has ended (ADR 0059), and the only writer of the
// state dev reads (health.mjs API_STATE). It is tsx watch's parent, so it knows exactly when tsx watch
// ends; and each server tsx watch starts reports to it how that server is (server-state.mjs, loaded
// with --import, writing the report file this process names: its own, never an earlier one's). A server tsx watch replaces
// on a saved file ends by SIGTERM (or, on Windows, without a word) and the next one follows; that is
// not the end, however long the next one takes to start. A server that ends by itself (a crash, a taken
// port, a bad .env) is the end: tsx watch starts no other until a file is saved.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { API_DIR, API_STATE, SERVER_REPORT_ENV, readJson, serverReportPath, writeState } from './health.mjs';
import { processStopper } from './processes.mjs';

// The API's own tsx, whatever directory it runs in.
const tsxPackage = createRequire(join(API_DIR, 'package.json')).resolve('tsx/package.json');
const { bin } = JSON.parse(readFileSync(tsxPackage, 'utf8'));
export const TSX = join(dirname(tsxPackage), typeof bin === 'string' ? bin : bin.tsx);
// --import takes a URL (a bare Windows path, C:\…, reads as a URL scheme).
export const SERVER_STATE = new URL('./server-state.mjs', import.meta.url).href;

/**
 * The decision, apart from the processes: `serverReported()` reads the server's report and publishes
 * whether the API has ended; `tsxEnded(code, signal)` publishes that it has, for good, blaming the
 * server if its last report says it ended by itself first. Each change of state is written once to
 * `state` (tagged with `run` and this process's pid); `note` hears why a server's end is the API's.
 */
export function apiAuthority({ run, state, report, note = () => {} }) {
  let written = null;
  let final = false;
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
    // None yet, or caught mid-write: read again on the next turn.
    if (!r) return;
    if (r.phase === 'exited' && r.signal === null) {
      if (publish({ phase: 'ended', process: 'server', server: r.pid, code: r.code, signal: null })) note(`the API server (pid ${r.pid}) ended by itself (exit code ${r.code}); tsx watch starts it again when a file is saved`);
      return;
    }
    // Running, or ended by a signal (tsx watch replacing it: the next one is coming), or a new one
    // after a saved file reran it.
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
export function startApiWatcher({ cwd, args, run, log: logPath, state = API_STATE, report = serverReportPath(randomUUID()), env = process.env, out = process.stdout, err = process.stderr, intervalMs = 200 }) {
  mkdirSync(dirname(logPath), { recursive: true });
  const log = openSync(logPath, 'w');
  const authority = apiAuthority({ run, state, report, note: (line) => writeSync(log, `\n[dev] ${line}\n`) });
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
