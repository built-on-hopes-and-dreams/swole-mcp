/// <reference types="node" />
// Timing a set (ADR 0071) over the real engine and timer, with the phone's sounds caught: the clock's
// time lands in the set, ticks it and starts its rest; nothing goes on playing for a set or workout that is over.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { played } from '../../../test/stubs/workout-alert';
import { createActiveWorkoutStore } from './active';
import { finishTimedSet, onTimedSet, startSetTiming } from './setTiming';
import { workoutTimer } from './timer';

const ME = '00000000-0000-4000-8000-000000000001';
const START = Date.parse('2026-12-24T10:00:00.000Z');

async function setup(t: { after: (fn: () => void) => void }) {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: START });
  const { engine } = testEngine(ME, { now: () => new Date(), catalog: [catalogOf([exerciseSchema.parse({ id: 'cat-plank', name: 'Plank', metrics: ['duration'] })])] });
  const active = createActiveWorkoutStore(engine);
  active.actions.start();
  await engine.settled();
  const workoutId = active.getState().workout!.id;
  await engine.run('add_workout_exercise', { workoutId, exerciseId: 'cat-plank' });
  const e = () => active.getState().workout!.exercises[0]!;
  for (const s of e().sets) active.actions.setRest(e().id, s.id, 60);
  await engine.settled();
  const stop = startSetTiming(active);
  t.after(() => {
    stop();
    workoutTimer.reset();
    mock.timers.reset();
  });
  const { output } = await engine.run<{ timer: { id: string } }>('create_timer', { name: 'Hold', direction: 'down', durationSec: 40, leadSec: 5, everySec: 10 });
  const hold = engine.aggregate('timer', { id: output.timer.id })!.value;
  const ref = (i: number) => ({ exerciseId: e().id, setId: e().sets[i]!.id });
  return { engine, active, workoutId, e, hold, ref };
}

test('a stopwatch stopped writes whole seconds, ticks the set and starts its rest', async (t) => {
  const { engine, active, workoutId, e, ref } = await setup(t);
  // Told once it is saved: what follows (the move to the next exercise) reads the workout with it in.
  const heard: [string, boolean][] = [];
  t.after(onTimedSet((s) => heard.push([s.setId, e().sets[0]!.doneAt !== null])));
  const first = ref(0);
  workoutTimer.stopwatch(workoutId, first);
  mock.timers.tick(47_600);
  finishTimedSet(active);
  await engine.settled();
  await new Promise((r) => setImmediate(r));
  assert.equal(e().sets[0]!.values.duration, 47);
  assert.ok(e().sets[0]!.doneAt);
  assert.deepEqual(heard, [[first.setId, true]]);
  const rest = workoutTimer.get();
  assert.ok(rest?.mode === 'countdown' && rest.rest?.setId === first.setId && rest.total === 60);
});

test('a countdown that ends writes itself down, its rest counted from the end', async (t) => {
  const { engine, workoutId, e, hold, ref } = await setup(t);
  workoutTimer.start(hold, { workoutId, set: ref(0), thenRestSec: 60 });
  assert.deepEqual(played.plan!.beeps, [START + 5000, START + 45_000, START + 105_000]);
  assert.deepEqual(played.plan!.cues.map((c) => c.say), ['30 seconds', '20 seconds', '10 seconds']);
  mock.timers.tick(45_000);
  assert.equal(e().sets[0]!.doneAt, null, 'the end tone plays out first');
  mock.timers.tick(1000);
  await engine.settled();
  assert.equal(e().sets[0]!.values.duration, 40);
  assert.equal(Date.parse(e().sets[0]!.doneAt!), START + 45_000);
  const rest = workoutTimer.get();
  assert.ok(rest?.mode === 'countdown' && rest.endsAt === START + 105_000);
});

test('a rest never takes the clock from a set being timed', async (t) => {
  const { workoutId, ref } = await setup(t);
  workoutTimer.stopwatch(workoutId, ref(0));
  workoutTimer.rest(workoutId, 60, ref(1));
  assert.equal(workoutTimer.get()?.mode, 'stopwatch');
  workoutTimer.reset();
  workoutTimer.rest(workoutId, 60, ref(1));
  assert.equal(workoutTimer.get()?.mode, 'countdown');
});

test('stopped while still getting into place, the set stays open', async (t) => {
  const { active, workoutId, e, hold, ref } = await setup(t);
  workoutTimer.start(hold, { workoutId, set: ref(0) });
  mock.timers.tick(3000);
  finishTimedSet(active);
  assert.equal(workoutTimer.get(), null);
  assert.equal(e().sets[0]!.doneAt, null);
});

test('nothing goes on for a set that was ticked by hand or removed, or a workout that ended', async (t) => {
  const { engine, active, workoutId, e, hold, ref } = await setup(t);
  workoutTimer.start(hold, { workoutId, set: ref(0) });
  active.actions.completeSet(e().id, e().sets[0]!.id);
  await engine.settled();
  assert.equal(workoutTimer.get(), null);
  assert.equal(played.plan, null);
  active.actions.addSet(e().id);
  await engine.settled();
  workoutTimer.start(hold, { workoutId, set: ref(1) });
  active.actions.removeSet(e().id, e().sets[1]!.id);
  await engine.settled();
  assert.equal(workoutTimer.get(), null);
  workoutTimer.countdown(workoutId, 60);
  active.actions.cancel();
  await engine.settled();
  assert.equal(workoutTimer.get(), null);
});
