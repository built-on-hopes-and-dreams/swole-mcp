import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { processStopper, restoreTerminal } from './processes.mjs';

/** A child as node:child_process gives it, recording what is done to it. */
function fakeChild(pid = 4242) {
  const c = Object.assign(new EventEmitter(), { pid, exitCode: null, signalCode: null, kills: [] });
  c.kill = (s) => void c.kills.push(s);
  return c;
}
/** A clock whose timers run when told. */
function timers() {
  const due = new Set();
  return { schedule: (fn) => (due.add(fn), fn), cancel: (fn) => void due.delete(fn), fire: () => [...due].forEach((fn) => (due.delete(fn), fn())), due };
}

test('Windows, Ctrl+C: nothing is killed at once (the console reaches every process); a child that exits by itself is left be', () => {
  const child = fakeChild();
  const t = timers();
  const ran = [];
  const stop = processStopper(child, { platform: 'win32', run: (...a) => (ran.push(a), { status: 0 }), ...t });
  stop.interrupt();
  assert.deepEqual(child.kills, [], 'no TerminateProcess of the wrapper alone');
  child.emit('exit', 0, null);
  t.fire();
  assert.deepEqual(ran, []);
  assert.equal(stop.endedHard(), false);
});

test('Windows, Ctrl+C: a child still running after the grace has its whole tree ended (taskkill /T /F), and the console is to be restored', () => {
  const child = fakeChild(77);
  const t = timers();
  const ran = [];
  const stop = processStopper(child, { platform: 'win32', run: (cmd, args) => (ran.push([cmd, ...args]), { status: 0 }), ...t });
  stop.interrupt();
  stop.interrupt(); // a second Ctrl+C: still one grace
  assert.equal(t.due.size, 1);
  t.fire();
  assert.deepEqual(ran, [['taskkill', '/pid', '77', '/T', '/F']]);
  assert.deepEqual(child.kills, []);
  assert.equal(stop.endedHard(), true);
});

test('Windows, a stop or a failed check: the tree is ended at once; a taskkill that fails is said', () => {
  const child = fakeChild(78);
  const said = [];
  const stop = processStopper(child, { platform: 'win32', run: () => ({ status: 1, stderr: 'Access is denied.' }), report: (m) => said.push(m), ...timers() });
  stop.terminate();
  assert.match(said[0], /taskkill \/pid 78 \/T \/F failed \(exit 1\): Access is denied\./);
  const gone = fakeChild(79);
  const quiet = [];
  processStopper(gone, { platform: 'win32', run: () => ({ status: 128 }), report: (m) => quiet.push(m), ...timers() }).terminate();
  assert.deepEqual(quiet, [], 'exited meanwhile (128): nothing to say');
});

test('elsewhere the signal is passed on: SIGTERM to turbo’s wrapper, the configured one on Ctrl+C', () => {
  const turbo = fakeChild();
  processStopper(turbo, { platform: 'linux' }).interrupt();
  assert.deepEqual(turbo.kills, ['SIGTERM']);
  const tsx = fakeChild();
  const stop = processStopper(tsx, { platform: 'linux', interruptSignal: 'SIGINT' });
  stop.interrupt();
  stop.terminate();
  assert.deepEqual(tsx.kills, ['SIGINT', 'SIGTERM']);
});

test('the console is given back: main screen, cursor, raw input off', () => {
  let written = '';
  const modes = [];
  restoreTerminal({ write: (s) => (written += s) }, { isTTY: true, setRawMode: (m) => void modes.push(m) });
  assert.equal(written, '\x1b[?1049l\x1b[?25h');
  assert.deepEqual(modes, [false]);
});

test('this platform, for real: a stop ends the child and the server it started, and the port is free again', { skip: process.platform === 'win32' && 'Linux and macOS only; the Windows path is the taskkill above' }, async () => {
  // A parent (as tsx's CLI) that starts a server (as the API) and passes SIGTERM on to it.
  const parent = spawn(process.execPath, [
    '-e',
    `const c = require('node:child_process').spawn(process.execPath, ['-e', "const s = require('node:net').createServer().listen(0, '127.0.0.1', () => console.log(s.address().port)); process.on('SIGTERM', () => s.close(() => process.exit(0)))"], { stdio: ['ignore', 'inherit', 'inherit'] }); process.on('SIGTERM', () => c.kill('SIGTERM')); c.on('exit', () => process.exit(0));`,
  ], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = Number(await new Promise((r) => parent.stdout.once('data', (b) => r(String(b).trim()))));
  const exited = new Promise((r) => parent.on('exit', r));
  processStopper(parent).terminate();
  await exited;
  const free = await new Promise((r) => {
    const s = createServer().once('error', () => r(false)).listen(port, '127.0.0.1', () => s.close(() => r(true)));
  });
  assert.equal(free, true);
});
