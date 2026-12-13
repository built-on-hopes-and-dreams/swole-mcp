/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAD_SETTLE_MS, createKeypadController, type FieldSpec } from './controller';

/** A fake clock: `tick(ms)` advances time and runs timers that came due. */
function fakeTime() {
  const clock = { t: 0 };
  let timers: { at: number; fn: () => void }[] = [];
  const later = (fn: () => void, ms: number) => {
    const timer = { at: clock.t + ms, fn };
    timers.push(timer);
    return () => {
      timers = timers.filter((x) => x !== timer);
    };
  };
  const tick = (ms: number) => {
    clock.t += ms;
    const due = timers.filter((x) => x.at <= clock.t);
    timers = timers.filter((x) => x.at > clock.t);
    due.forEach((x) => x.fn());
  };
  return { clock, later, tick };
}

function setup() {
  const time = fakeTime();
  const clock = time.clock;
  const c = createKeypadController({ now: () => clock.t, later: time.later });
  const typed: [string, string][] = [];
  const left: [string, string, boolean][] = [];
  const renders = new Map<string, number>();
  let padRenders = 0;
  c.subscribePad(() => padRenders++);
  const field = (id: string, text = '', extra: Partial<FieldSpec> = {}) => {
    c.register(id, { label: id, extra: 'dot', step: 2.5, locked: false, onType: (v) => typed.push([id, v]), onLeave: (v, closing) => left.push([id, v, closing]), ...extra }, text);
    renders.set(id, 0);
    c.subscribeField(id, () => renders.set(id, renders.get(id)! + 1));
  };
  const keys = (...ks: Parameters<typeof c.press>[0][]) => ks.forEach((k) => c.press(k));
  const text = (id: string) => c.snapshot(id)!.text;
  const resetCounts = () => {
    for (const k of renders.keys()) renders.set(k, 0);
    padRenders = 0;
  };
  return { c, field, keys, text, typed, left, renders, pad: () => padRenders, resetCounts, clock, tick: time.tick };
}

test("the user's sequence: A 5 0, tap B, 6 lands in B", () => {
  const { c, field, keys, text } = setup();
  field('A');
  field('B');
  c.activate('A');
  keys('5', '0');
  c.activate('B'); // the tap on B, before native focus moves
  keys('6');
  assert.equal(text('A'), '50');
  assert.equal(text('B'), '6');
});

test('native events arriving late (A blur, B focus after the key) change nothing', () => {
  const { c, field, keys, text } = setup();
  field('A');
  field('B');
  c.activate('A');
  keys('5', '0');
  c.activate('B');
  keys('6');
  c.deactivate('A'); // late blur of A
  c.activate('B'); // late focus of B
  keys('2');
  assert.equal(c.active(), 'B');
  assert.equal(text('A'), '50');
  assert.equal(text('B'), '62');
});

test('a key never needs a re-render to reach the newly active field', () => {
  // The old pad handed each key the field captured when the pad last rendered. Here nothing
  // renders between activate and press: the key must still go to B.
  const { c, field, keys, text } = setup();
  field('A', '40');
  field('B', '8');
  c.activate('A');
  c.activate('B');
  keys('1', '2');
  assert.equal(text('A'), '40');
  assert.equal(text('B'), '12'); // select-all on activate: first key replaces
});

test('rapid typing: every key lands, in order, with stale native selections ignored', () => {
  const { c, field, keys, text, clock } = setup();
  field('A');
  c.activate('A');
  const seq = ['1', '0', '2', '5', 'extra', '5'] as const;
  for (const k of seq) {
    keys(k);
    clock.t += 30; // 30 ms per key
    c.nativeSelection('A', { start: 1, end: 1 }); // native reporting an older caret
  }
  assert.equal(text('A'), '1025.5');
});

test('a user selection after things settle is respected (select part, type over)', () => {
  const { c, field, keys, text, clock } = setup();
  field('A', '102.5');
  c.activate('A');
  clock.t += 1000;
  c.nativeSelection('A', { start: 0, end: 3 }); // user selects "102"
  keys('9', '0');
  assert.equal(text('A'), '90.5');
});

test('a key re-renders only the field it edits; a focus change only the two fields and the pad', () => {
  const { c, field, keys, renders, pad, resetCounts } = setup();
  for (let i = 0; i < 18; i++) field(`f${i}`);
  c.activate('f0');
  resetCounts();
  keys('5');
  assert.deepEqual([...renders].filter(([, n]) => n > 0), [['f0', 1]]);
  assert.equal(pad(), 0);
  resetCounts();
  c.activate('f7');
  assert.deepEqual([...renders].filter(([, n]) => n > 0).sort(), [['f0', 1], ['f7', 1]]);
  assert.equal(pad(), 1);
});

test('typing reports each edit; leaving reports once, and whether the pad closed', () => {
  const { c, field, keys, typed, left } = setup();
  field('A');
  field('B');
  c.activate('A');
  keys('5', '0');
  c.activate('B');
  keys('6');
  c.deactivate('B');
  assert.deepEqual(typed, [['A', '5'], ['A', '50'], ['B', '6']]);
  assert.deepEqual(left, [['A', '50', false], ['B', '6', true]]);
});

test('a field removed while active reports its text and closes the pad', () => {
  const { c, field, keys, left } = setup();
  field('A');
  c.activate('A');
  keys('7');
  c.unregister('A');
  assert.equal(c.active(), null);
  assert.deepEqual(left, [['A', '7', true]]);
});

test('locked fields take no focus and no keys', () => {
  const { c, field, keys, text } = setup();
  field('A', '5', { locked: true });
  c.activate('A');
  keys('9');
  assert.equal(c.active(), null);
  assert.equal(text('A'), '5');
});

test('next/previous follow order and skip locked fields; next on the last closes', () => {
  const { c, field } = setup();
  field('kg1', '', { order: 10 });
  field('reps1', '', { order: 11, locked: true });
  field('kg2', '', { order: 20 });
  c.activate('kg1');
  assert.equal(c.move(1), true);
  assert.equal(c.active(), 'kg2');
  c.move(-1);
  assert.equal(c.active(), 'kg1');
  c.activate('kg2');
  c.move(1);
  assert.equal(c.active(), null);
});

test('the extra key and step keys use the active field at press time', () => {
  const { c, field, keys, text } = setup();
  field('kg', '80', { extra: 'dot', step: 2.5 });
  field('height', '5', { extra: 'sep', step: 0 });
  c.activate('kg');
  keys('up');
  assert.equal(text('kg'), '82.5');
  c.activate('height');
  c.nativeSelection('height', { start: 1, end: 1 });
  keys('down'); // no step on this field: ignored
  assert.equal(text('height'), '5');
});

// ── ADR 0015: pad and spotlight are derived from the active field ──

test('tap A, tap B, tap A in one row: the row stays in the spotlight the whole time', () => {
  // The bug: each cell switched the spotlight on (focus) and off (blur) itself, and with A and B in
  // the same row, A's "on" ran before B's "off" on the second tap, leaving everything lit.
  const { c, field } = setup();
  field('kg1', '', { group: 'set1' });
  field('reps1', '', { group: 'set1' });
  const seen: (string | null)[] = [];
  c.subscribePad(() => seen.push(c.pad().group));
  c.activate('kg1');
  c.activate('reps1');
  c.activate('kg1');
  // Late native events in either order change nothing.
  c.deactivate('reps1');
  c.activate('kg1');
  assert.equal(c.pad().group, 'set1');
  assert.equal(c.pad().open, true);
  assert.ok(seen.every((g) => g === 'set1'), `spotlight went off: ${seen.join(',')}`);
});

test('every order of taps across rows: spotlight and pad always follow the active field', () => {
  const { c, field } = setup();
  const ids = ['kg1', 'reps1', 'kg2', 'reps2'];
  for (const id of ids) field(id, '', { group: id.slice(-1) });
  // Every sequence of 4 taps (256), including re-tapping the same field.
  for (let n = 0; n < 4 ** 4; n++) {
    const seq = [0, 1, 2, 3].map((i) => ids[Math.floor(n / 4 ** i) % 4]!);
    for (const id of seq) {
      c.activate(id);
      assert.equal(c.active(), id);
      assert.equal(c.pad().field, id);
      assert.equal(c.pad().group, id.slice(-1));
      assert.equal(c.pad().open, true);
    }
  }
});

test('Done: the pad and spotlight close after the settle delay, and stay closed', () => {
  const { c, field, tick } = setup();
  field('A', '', { group: 'r1' });
  c.activate('A');
  c.close();
  assert.equal(c.pad().field, null);
  assert.equal(c.pad().open, true); // settling
  tick(PAD_SETTLE_MS);
  assert.deepEqual([c.pad().open, c.pad().group], [false, null]);
  tick(1000);
  assert.deepEqual([c.pad().open, c.pad().group], [false, null]);
});

test('a native move (blur, then focus) inside the settle delay never closes the pad or spotlight', () => {
  const { c, field, tick } = setup();
  field('A', '', { group: 'r1' });
  field('B', '', { group: 'r2' });
  c.activate('A');
  const opens: boolean[] = [];
  c.subscribePad(() => opens.push(c.pad().open));
  c.deactivate('A'); // native blur
  tick(10);
  c.activate('B'); // native focus
  tick(PAD_SETTLE_MS * 2); // the old close timer must not fire
  assert.ok(opens.every(Boolean));
  assert.deepEqual([c.pad().open, c.pad().group, c.active()], [true, 'r2', 'B']);
});

test('reopening right after Done cancels the pending close', () => {
  const { c, field, tick } = setup();
  field('A');
  c.activate('A');
  c.close();
  tick(PAD_SETTLE_MS - 1);
  c.activate('A');
  tick(PAD_SETTLE_MS * 2);
  assert.equal(c.pad().open, true);
});

test('re-tapping the active field changes nothing (no renders, caret kept)', () => {
  const { c, field, keys, renders, pad, resetCounts, text } = setup();
  field('A', '80');
  c.activate('A');
  keys('9');
  resetCounts();
  c.activate('A');
  assert.equal(pad(), 0);
  assert.equal(renders.get('A'), 0);
  keys('5');
  assert.equal(text('A'), '95');
});

test('tap outside closes; tap inside keeps; a tap on another field already moved there', () => {
  const { c, field } = setup();
  const rect = (x: number, y: number) => (cb: (x: number, y: number, w: number, h: number) => void) => cb(x, y, 60, 44);
  field('A', '', { measure: rect(100, 200) });
  field('B', '', { measure: rect(200, 200) });
  c.activate('A');
  c.tapAt(130, 220); // inside A
  assert.equal(c.active(), 'A');
  c.activate('B'); // the tap on B ran first
  c.tapAt(230, 220);
  assert.equal(c.active(), 'B');
  c.tapAt(10, 10); // the header, a button, empty space
  assert.equal(c.active(), null);
});

test('tap outside closes even when the field has no native focus to lose', () => {
  const { c, field } = setup();
  field('A'); // no measure: nothing native to ask
  c.activate('A');
  c.tapAt(0, 0);
  assert.equal(c.active(), null);
});

test('ticking the set while typing in it: saves the value, closes the pad and the spotlight', () => {
  const { c, field, keys, left, tick } = setup();
  const spec = { group: 'set1', locked: false };
  field('A', '', spec);
  c.activate('A');
  keys('6', '0');
  c.update('A', { ...c.activeSpec()!, locked: true }); // the row re-renders as done
  assert.equal(c.active(), null);
  assert.deepEqual(left, [['A', '60', true]]);
  keys('1'); // nothing to type into
  assert.equal(c.snapshot('A')!.text, '60');
  tick(PAD_SETTLE_MS);
  assert.deepEqual([c.pad().open, c.pad().group], [false, null]);
});

test('collapsing the card of the active field closes it; next/previous skip collapsed cards', () => {
  const { c, field } = setup();
  field('a1', '', { order: 10 });
  field('b1', '', { order: 1010, hidden: true }); // second card, collapsed
  field('c1', '', { order: 2010 });
  c.activate('a1');
  c.move(1);
  assert.equal(c.active(), 'c1');
  c.activate('b1'); // can't be reached while hidden
  assert.equal(c.active(), 'c1');
  c.update('c1', { ...c.activeSpec()!, hidden: true });
  assert.equal(c.active(), null);
});

test('deleting the active set (or the screen going away): saves once, closes, keys go nowhere', () => {
  const { c, field, keys, left, tick } = setup();
  field('A', '', { group: 'set1' });
  field('B', '', { group: 'set2' });
  c.activate('A');
  keys('4');
  c.unregister('A');
  c.unregister('A'); // a second cleanup is harmless
  keys('5');
  assert.deepEqual(left, [['A', '4', true]]);
  assert.equal(c.active(), null);
  tick(PAD_SETTLE_MS);
  assert.equal(c.pad().open, false);
  c.unregister('B');
  assert.equal(c.pad().open, false);
});

test('finishing the workout with a field open: every field goes, one save, pad closed', () => {
  const { c, field, keys, left, tick } = setup();
  for (let i = 0; i < 6; i++) field(`f${i}`, '', { group: `s${i >> 1}` });
  c.activate('f3');
  keys('8');
  for (let i = 0; i < 6; i++) c.unregister(`f${i}`);
  tick(PAD_SETTLE_MS);
  assert.deepEqual(left, [['f3', '8', true]]);
  assert.deepEqual([c.active(), c.pad().open, c.pad().group], [null, false, null]);
});

test('previous on the first field stays there; next on the last closes', () => {
  const { c, field } = setup();
  field('kg1', '', { order: 10 });
  field('reps1', '', { order: 11 });
  c.activate('kg1');
  c.move(-1);
  assert.equal(c.active(), 'kg1');
  c.activate('reps1');
  c.move(1);
  assert.equal(c.active(), null);
});

test('the pad shows the new label when the active row is renumbered (a set above deleted)', () => {
  const { c, field } = setup();
  field('A', '', { label: 'Set 3 · kg' });
  c.activate('A');
  c.update('A', { ...c.activeSpec()!, label: 'Set 2 · kg' });
  assert.equal(c.pad().label, 'Set 2 · kg');
});
