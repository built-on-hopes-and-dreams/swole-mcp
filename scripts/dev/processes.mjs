// Stopping a dev process and every process it started (scripts/dev/dev.mjs: turbo, its tasks;
// scripts/dev/api-watcher.mjs: tsx and the API server tsx runs), so nothing is left holding the API's port.
//
// Windows never ends a process's children with it, and Node's `child.kill(signal)` there is
// TerminateProcess of that one process, whatever the signal: turbo's npm wrapper (a node process) dies
// and turbo.exe keeps running; tsx's CLI dies and the server it started keeps port 3000. So on Windows a
// tree ends with `taskkill /pid <pid> /T /F`, which ends the process and its descendants; turbo 2.11
// also keeps each task's processes in a kill-on-close job object (crates/turborepo-process/src/
// job_object.rs), so a task's whole tree goes with turbo.exe.
//
// Ctrl+C on Windows reaches every process on the console by itself (or turbo's terminal UI reads it as
// a key and stops its tasks), so the parent kills nothing at first: it waits up to STOP_GRACE_MS for
// the child to exit, then ends the tree. Elsewhere the terminal sends SIGINT to the foreground process
// group, and the parent passes a signal on (turbo's wrapper hands SIGTERM to turbo, which stops its
// tasks; tsx passes SIGINT to the server).
import { spawnSync } from 'node:child_process';

/** How long a Ctrl+C on Windows waits for the child to exit by itself before its tree is ended. */
export const STOP_GRACE_MS = 10_000;

/**
 * Stops `child` and its descendants. `interrupt` (Ctrl+C) and `terminate` (a stop asked for, a failed
 * check); `endedHard` says whether the tree was ended by force, so the console's state (alternate
 * screen, cursor, raw input), which those processes would have restored, is restored by the parent.
 */
export function processStopper(child, { platform = process.platform, interruptSignal = 'SIGTERM', graceMs = STOP_GRACE_MS, run = spawnSync, schedule = setTimeout, cancel = clearTimeout, report = (m) => console.error(m) } = {}) {
  let exited = child.exitCode !== null || child.signalCode !== null;
  let hard = false;
  let grace = null;
  child.once('exit', () => {
    exited = true;
    if (grace) cancel(grace);
    grace = null;
  });
  const endTree = () => {
    if (exited) return;
    hard = true;
    const r = run('taskkill', ['/pid', String(child.pid), '/T', '/F'], { encoding: 'utf8' });
    // 128: no such process (it exited meanwhile). Anything else is said, never swallowed.
    if (r.error || (r.status !== 0 && r.status !== 128)) report(`taskkill /pid ${child.pid} /T /F failed (${r.error?.message ?? `exit ${r.status}`}): ${(r.stderr ?? '').trim()}`);
  };
  return {
    interrupt() {
      if (exited) return;
      if (platform !== 'win32') {
        child.kill(interruptSignal);
        return;
      }
      grace ??= schedule(endTree, graceMs);
    },
    terminate() {
      if (exited) return;
      if (platform === 'win32') endTree();
      else child.kill('SIGTERM');
    },
    endedHard: () => hard,
  };
}

/** Gives the console back as turbo's terminal UI found it: the main screen, the cursor, and line input (raw mode off). */
export function restoreTerminal(stdout = process.stdout, stdin = process.stdin) {
  stdout.write('\x1b[?1049l\x1b[?25h');
  if (stdin.isTTY) stdin.setRawMode(false);
}
