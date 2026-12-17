/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeypad, type FieldInfo, type KeypadKey } from './fields';

/** Timers we run by hand, and a native side that records calls and focuses like Android: old blur, then new focus. */
function setup() {
  let timers: { fn: () => void; id: number }[] = [];
  let n = 0;
  const later = ((fn: () => void) => {
    const id = ++n;
    timers.push({ fn, id });
    return id;
  }) as unknown as typeof setTimeout;
  const cancel = ((id: number) => {
    timers = timers.filter((t) => t.id !== id);
  }) as unknown as typeof clearTimeout;
  const flush = () => {
    const run = timers;
    timers = [];
    run.forEach((t) => t.fn());
  };
  const calls: string[] = [];
  let current: string | null = null;
  const native = {
    press: (k: KeypadKey) => calls.push(`press ${k}`),
    blurFocused: () => {
      calls.push('blur');
      if (current) kp.blurred(current);
      current = null;
    },
    tapAt: (x: number, y: number) => calls.push(`tap ${x},${y}`),
  };
  const kp = createKeypad({ native, later, cancel });
  const focus = (id: string) => {
    if (current === id) return;
    if (current) kp.blurred(current);
    current = id;
    kp.focused(id);
  };
  const field = (id: string, over: Partial<FieldInfo> = {}) =>
    kp.register(id, { label: id, extra: 'dot', step: 2.5, group: `g-${id[1]}`, reachable: true, focus: () => focus(id), blur: () => current === id && native.blurFocused(), ...over });
  return { kp, flush, calls, focus, field, current: () => current };
}

test('focus opens the pad with that field’s label, keys and row', () => {
  const s = setup();
  s.field('a1', { order: 0 });
  s.focus('a1');
  assert.deepEqual(s.kp.pad(), { field: 'a1', open: true, group: 'g-1', label: 'a1', extra: 'dot', step: 2.5 });
});

test('moving A → B never closes the pad or the spotlight in between', () => {
  const s = setup();
  s.field('a1');
  s.field('b2', { extra: null, step: 1 });
  let closed = 0;
  s.kp.subscribePad(() => {
    if (!s.kp.pad().open) closed++;
  });
  s.focus('a1');
  s.focus('b2');
  s.flush();
  assert.equal(closed, 0);
  assert.deepEqual(s.kp.pad(), { field: 'b2', open: true, group: 'g-2', label: 'b2', extra: null, step: 1 });
});

test('A, B, A in one row: the row stays lit throughout', () => {
  const s = setup();
  s.field('a1', { group: 'row' });
  s.field('b1', { group: 'row' });
  const groups: (string | null)[] = [];
  s.kp.subscribePad(() => groups.push(s.kp.pad().group));
  for (const id of ['a1', 'b1', 'a1']) {
    s.focus(id);
    s.flush();
  }
  assert.ok(groups.every((g) => g === 'row'), String(groups));
  assert.equal(s.kp.active(), 'a1');
});

test('blur closes the pad after the settle, keeping the last keys for the slide', () => {
  const s = setup();
  s.field('a1');
  s.focus('a1');
  s.kp.close();
  assert.equal(s.kp.pad().open, true); // still settling
  s.flush();
  assert.deepEqual(s.kp.pad(), { field: null, open: false, group: null, label: 'a1', extra: 'dot', step: 2.5 });
  assert.deepEqual(s.calls, ['blur']);
});

test('keys and taps go to the native side, which knows the focused field', () => {
  const s = setup();
  s.kp.press('5');
  s.kp.tapAt(10, 20);
  assert.deepEqual(s.calls, ['press 5', 'tap 10,20']);
});

test('next and previous follow the order and skip fields that can’t take focus', () => {
  const s = setup();
  s.field('k1', { order: 0 });
  s.field('r1', { order: 1, reachable: false }); // done set
  s.field('k2', { order: 10 });
  s.field('r2', { order: 11 });
  s.focus('k1');
  s.kp.move(1);
  assert.equal(s.current(), 'k2');
  s.kp.move(-1);
  assert.equal(s.current(), 'k1');
  s.kp.move(-1); // first: stays
  assert.equal(s.current(), 'k1');
});

test('next on the last field closes the pad', () => {
  const s = setup();
  s.field('k1', { order: 0 });
  s.field('r1', { order: 1 });
  s.focus('r1');
  s.kp.move(1);
  s.flush();
  assert.equal(s.current(), null);
  assert.equal(s.kp.pad().open, false);
});

test('the arrows move to the same column in the next or previous set, past sets that can’t take focus', () => {
  const s = setup();
  // Set rows by group: s1 (load, reps), s2 done, s3 (load, reps), s4 (time only).
  s.field('a1', { order: 0, group: 's1' });
  s.field('b1', { order: 1, group: 's1' });
  s.field('a2', { order: 10, group: 's2', reachable: false });
  s.field('b2', { order: 11, group: 's2', reachable: false });
  s.field('a3', { order: 20, group: 's3' });
  s.field('b3', { order: 21, group: 's3' });
  s.field('c4', { order: 30, group: 's4' });
  s.focus('b1');
  s.kp.moveSet(1);
  assert.equal(s.current(), 'b3');
  s.kp.moveSet(1); // fewer columns: its last
  assert.equal(s.current(), 'c4');
  s.kp.moveSet(1); // last set: stays, pad stays up
  s.flush();
  assert.equal(s.current(), 'c4');
  assert.equal(s.kp.pad().open, true);
  s.kp.moveSet(-1);
  assert.equal(s.current(), 'a3');
  s.kp.moveSet(-1);
  assert.equal(s.current(), 'a1');
  s.kp.moveSet(-1); // first set: stays
  assert.equal(s.current(), 'a1');
});

test('next goes through every field of a set, then on to the next set', () => {
  const s = setup();
  s.field('a1', { order: 0, group: 's1' });
  s.field('b1', { order: 1, group: 's1' });
  s.field('a2', { order: 10, group: 's2' });
  s.focus('a1');
  s.kp.move(1);
  assert.equal(s.current(), 'b1');
  s.kp.move(1);
  assert.equal(s.current(), 'a2');
});

test('the focused field going away (row deleted, screen left) closes the pad', () => {
  const s = setup();
  s.field('a1');
  s.focus('a1');
  s.kp.unregister('a1');
  s.flush();
  assert.equal(s.kp.active(), null);
  assert.equal(s.kp.pad().open, false);
});

test('a label change on the focused field updates the pad; an equal one notifies nobody', () => {
  const s = setup();
  s.field('a1');
  s.focus('a1');
  let changes = 0;
  s.kp.subscribePad(() => changes++);
  s.field('a1');
  assert.equal(changes, 0);
  s.field('a1', { label: 'Set 1 · lb', step: 5 });
  assert.equal(changes, 1);
  assert.equal(s.kp.pad().label, 'Set 1 · lb');
});

test('without the native field, close blurs the focused field itself', () => {
  let blurred = 0;
  const kp = createKeypad({ native: null });
  kp.register('a1', { label: 'a1', extra: null, step: 1, reachable: true, focus: () => {}, blur: () => blurred++ });
  kp.focused('a1');
  kp.close();
  assert.equal(blurred, 1);
});

test('a field’s save waits for the pad to close, not for each move', () => {
  const s = setup();
  s.field('a1');
  s.field('b1');
  const saved: string[] = [];
  s.focus('a1');
  s.kp.blurred('a1', () => saved.push('a1'));
  s.kp.focused('b1');
  s.flush();
  assert.equal(saved.length, 0);
  s.kp.blurred('b1', () => saved.push('b1'));
  s.flush();
  assert.deepEqual(saved, ['a1', 'b1']);
});
