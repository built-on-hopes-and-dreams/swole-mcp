/// <reference types="node" />
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { withSuperset, type WorkoutExercise } from '@swole/shared';
import { ADVANCE_DELAY_MS, allSetsDone, applyAdvance, createAutoAdvance, planAdvance, type Advance } from './autoAdvance';

const T = '2026-12-13T10:00:00.000Z';
/** An exercise from a done pattern: 'xx.' = three sets, first two done. '' = no sets. */
const ex = (id: string, pattern: string): WorkoutExercise => ({
  id,
  exerciseId: id,
  name: id,
  metrics: ['load', 'reps'],
  setTypes: ['main'],
  display: {},
  note: '',
  templateExerciseId: null, supersetId: null, progression: null,
  sets: [...pattern].map((c, i) => ({ id: `${id}${i}`, type: 'main', values: {}, restSec: null, note: '', templateSetId: null, turn: null, doneAt: c === 'x' ? T : null })),
});
const wk = (...exercises: WorkoutExercise[]) => ({ exercises });
const tick = (w: ReturnType<typeof wk>, setId: string) => ({
  exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, doneAt: T } : s)) })),
});

test('next exercise: the one after it, skipping finished and empty ones, wrapping to the top', () => {
  const w = wk(ex('a', '..'), ex('b', 'xx'), ex('c', 'xx'), ex('d', ''), ex('e', 'x.'));
  assert.deepEqual(planAdvance(w, 'b')!.open, ['e']); // c done, d has no sets
  assert.deepEqual(planAdvance(wk(ex('a', '..'), ex('b', 'xx')), 'b')!.open, ['a']); // last one: first open from the top
  assert.equal(planAdvance(wk(ex('a', 'xx'), ex('b', 'xx')), 'b')!.open, null); // all done
});

test('a finished exercise collapses and the next opens; other open cards stay', () => {
  const w = wk(ex('a', 'xx'), ex('b', 'x.'), ex('c', '..'));
  const a = planAdvance(w, 'a');
  assert.deepEqual(a, { collapse: ['a'], open: ['b'] });
  assert.deepEqual([...applyAdvance(new Set(['a', 'c']), a!)].sort(), ['b', 'c']);
  // The next card already open: stays open, nothing else changes.
  assert.deepEqual([...applyAdvance(new Set(['a', 'b']), a!)], ['b']);
});

test('last exercise finished: the first exercise with an open set opens', () => {
  const w = wk(ex('a', 'x.'), ex('b', 'xx'), ex('c', 'xx'));
  assert.deepEqual(planAdvance(w, 'c'), { collapse: ['c'], open: ['a'] });
});

test('everything done: the card only collapses', () => {
  const w = wk(ex('a', 'xx'), ex('b', 'xx'));
  assert.deepEqual(planAdvance(w, 'b'), { collapse: ['b'], open: null });
  assert.deepEqual([...applyAdvance(new Set(['b']), { collapse: ['b'], open: null })], []);
});

test('no advance for an unfinished, empty or missing exercise', () => {
  const w = wk(ex('a', 'x.'), ex('b', ''));
  assert.equal(planAdvance(w, 'a'), null);
  assert.equal(planAdvance(w, 'b'), null);
  assert.equal(planAdvance(w, 'gone'), null);
});

test('End is solid only when every set is done; empty exercises do not count; no sets is not done', () => {
  assert.equal(allSetsDone(wk(ex('a', 'xx'), ex('b', 'x.'))), false);
  assert.equal(allSetsDone(wk(ex('a', 'xx'), ex('b', ''))), true);
  assert.equal(allSetsDone(wk(ex('a', ''))), false);
  assert.equal(allSetsDone(wk()), false);
});

/** A controller over a mutable workout, with fake timers. */
function harness(start: ReturnType<typeof wk>) {
  let w: ReturnType<typeof wk> | null = start;
  let busy = false;
  const applied: Advance[] = [];
  const c = createAutoAdvance({ read: () => w, busy: () => busy, apply: (a) => applied.push(a) });
  return {
    c,
    applied,
    set: (next: ReturnType<typeof wk> | null) => (w = next),
    get: () => w!,
    busy: (b: boolean) => (busy = b),
  };
}

const withTimers = (fn: () => void) => () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    fn();
  } finally {
    mock.timers.reset();
  }
};

test(
  'the move waits for the tick to play, then happens once',
  withTimers(() => {
    const h = harness(wk(ex('a', 'x.'), ex('b', '..')));
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    mock.timers.tick(ADVANCE_DELAY_MS - 1);
    assert.equal(h.applied.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(h.applied, [{ collapse: ['a'], open: ['b'] }]);
    mock.timers.tick(ADVANCE_DELAY_MS * 2);
    assert.equal(h.applied.length, 1);
  }),
);

test(
  'out-of-order ticks: only the tick that finishes the exercise starts the pause',
  withTimers(() => {
    const h = harness(wk(ex('a', '...'), ex('b', '..')));
    for (const id of ['a2', 'a0']) {
      h.set(tick(h.get(), id));
      h.c.ticked('a');
      assert.equal(h.c.pending(), null);
    }
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    assert.equal(h.c.pending(), 'a');
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.deepEqual(h.applied, [{ collapse: ['a'], open: ['b'] }]);
  }),
);

test(
  'a touch during the pause cancels it (un-tick, manual toggle, scroll, reorder, add…)',
  withTimers(() => {
    const h = harness(wk(ex('a', 'x.'), ex('b', '..')));
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    mock.timers.tick(200);
    h.c.touched();
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.equal(h.applied.length, 0);
  }),
);

test(
  'un-ticked or removed by the time it fires: nothing moves',
  withTimers(() => {
    const start = wk(ex('a', 'x.'), ex('b', '..'));
    const h = harness(start);
    h.set(tick(start, 'a1'));
    h.c.ticked('a');
    h.set(start); // a1 back to not done
    mock.timers.tick(ADVANCE_DELAY_MS);
    h.set(tick(start, 'a1'));
    h.c.ticked('a');
    h.set(wk(ex('b', '..'))); // exercise removed
    mock.timers.tick(ADVANCE_DELAY_MS);
    h.set(null); // workout ended
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.equal(h.applied.length, 0);
  }),
);

test(
  'the target is chosen when it fires, from the workout as it is then',
  withTimers(() => {
    const h = harness(wk(ex('a', 'x.'), ex('b', '..'), ex('c', '..')));
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    // b finished meanwhile (say, from a resumed session): c opens instead.
    h.set({ exercises: h.get().exercises.map((e) => (e.id === 'b' ? ex('b', 'xx') : e)) });
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.deepEqual(h.applied, [{ collapse: ['a'], open: ['c'] }]);
  }),
);

test(
  'keypad open when it fires: nothing moves under the field',
  withTimers(() => {
    const h = harness(wk(ex('a', 'x.'), ex('b', '..')));
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    h.busy(true);
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.equal(h.applied.length, 0);
  }),
);

test(
  'a second finishing tick replaces the first pause',
  withTimers(() => {
    const h = harness(wk(ex('a', 'x.'), ex('b', 'x.'), ex('c', '..')));
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    mock.timers.tick(300);
    h.set(tick(h.get(), 'b1'));
    h.c.ticked('b');
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.deepEqual(h.applied, [{ collapse: ['b'], open: ['c'] }]);
  }),
);

test(
  'leaving the app applies it at once; unmount drops it',
  withTimers(() => {
    const h = harness(wk(ex('a', 'x.'), ex('b', '..')));
    h.set(tick(h.get(), 'a1'));
    h.c.ticked('a');
    h.c.flush();
    assert.deepEqual(h.applied, [{ collapse: ['a'], open: ['b'] }]);
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.equal(h.applied.length, 1);
    h.c.flush(); // nothing pending: no-op
    assert.equal(h.applied.length, 1);

    const g = harness(wk(ex('a', 'x.'), ex('b', '..')));
    g.set(tick(g.get(), 'a1'));
    g.c.ticked('a');
    g.c.dispose();
    mock.timers.tick(ADVANCE_DELAY_MS);
    assert.equal(g.applied.length, 0);
  }),
);

test('a superset is one card: it closes when all of it is done, and opens whole', () => {
  const pair = (...e: WorkoutExercise[]) => withSuperset(e, { id: 'g', instanceIds: ['b', 'c'] });
  const half = { exercises: pair(ex('a', 'xx'), ex('b', 'xx'), ex('c', 'x.'), ex('d', '..')) };
  assert.equal(planAdvance(half, 'b'), null, "b's sets are done, the superset's aren't");
  assert.deepEqual(planAdvance(half, 'a'), { collapse: ['a'], open: ['b', 'c'] });
  const whole = tick(half, 'c1');
  assert.deepEqual(planAdvance(whole, 'b'), { collapse: ['b', 'c'], open: ['d'] });
});
