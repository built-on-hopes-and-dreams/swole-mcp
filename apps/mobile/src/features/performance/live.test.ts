import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TemplateExercise, Workout } from '@swole/shared';
import { testDb } from '../../../test/node-sqlite';
import { createTemplateStore } from '../templates/templates';
import { createActiveWorkoutStore } from '../workout/active';
import { createLiveRecords, type MedalNews } from './live';
import { rankAgainstLog } from './records';

let clock = Date.parse('2026-12-14T10:00:00.000Z');
const tick = () => new Date((clock += 60_000)).toISOString();
const facts = { name: 'Bench', metrics: ['load', 'reps'], bodyFraction: 0, setTypes: ['main'], defaults: {} };

function setup() {
  const db = testDb();
  const library = { get: (id: string) => (id === 'cat-bench' ? (facts as never) : undefined), prefs: () => new Map() };
  const templates = createTemplateStore(db, { uuid: randomUUID, kick: () => {}, now: tick });
  const active = createActiveWorkoutStore(db, { kick: () => {} }, library, { uuid: randomUUID, now: tick });
  const live = createLiveRecords(db, library);
  active.subscribe((s) => live.update(s.workout));
  db.subscribe(['workouts'], () => live.update(active.getState().workout));
  const news: MedalNews[] = [];
  const batches: MedalNews[][] = [];
  const cleared: string[] = [];
  let resets = 0;
  live.listen({
    onNews: (b) => {
      batches.push(b);
      news.push(...b);
    },
    onCleared: (id) => cleared.push(id),
    onReset: () => resets++,
  });
  const bench: TemplateExercise = {
    id: randomUUID(), exerciseId: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: '',
    sets: Array.from({ length: 2 }, () => ({ id: randomUUID(), type: 'main' as const, values: { load: 100, reps: 5 }, restSec: null, note: '', doneAt: null })),
  };
  templates.editor.actions.open(null, { name: 'Push', note: '', exercises: [bench] });
  const saved = templates.editor.actions.save();
  assert.ok(saved.ok);
  const start = () => {
    active.actions.start(saved.template);
    live.update(active.getState().workout); // the scope's first ranking, which makes no news
    const e = active.getState().workout!.exercises[0]!;
    return { e, sets: e.sets };
  };
  const finish = (): Workout => {
    active.actions.rename('Push');
    return active.actions.finish()!;
  };
  return { db, active, live, news, batches, cleared, start, finish, resets: () => resets };
}

test('live medals: a tick makes news, a reset clears it, finishing keeps the medals', () => {
  const { active, live, news, batches, cleared, start, finish, resets } = setup();
  // First session: 100 × 5 twice. Nothing to beat, so no medals.
  {
    const { e, sets } = start();
    for (const s of sets) active.actions.completeSet(e.id, s.id);
    assert.equal(news.length, 0);
    assert.deepEqual(finish().records, []);
  }
  // Second session: 105 × 5 is a new best.
  const { e, sets } = start();
  active.actions.setValue(e.id, sets[0]!.id, 'load', 105);
  assert.equal(news.length, 0, 'editing an open set makes no news');
  active.actions.completeSet(e.id, sets[0]!.id);
  assert.equal(news.length, 1);
  assert.equal(news[0]!.setId, sets[0]!.id);
  assert.deepEqual(news[0]!.medals.map((m) => [m.metric, m.medal]), [['e1rm', 1], ['heaviest', 1], ['set_volume', 1]]);
  assert.equal(live.getState().bySet[sets[0]!.id], 1);
  // Reset: the medal goes, and the notice with it.
  active.actions.resetSet(e.id, sets[0]!.id);
  assert.equal(live.getState().bySet[sets[0]!.id], undefined);
  assert.ok(cleared.includes(sets[0]!.id));
  // Ticked again, then the second set (100 × 5, a tie): one more piece of news, for set 1 only.
  active.actions.completeSet(e.id, sets[0]!.id);
  active.actions.completeSet(e.id, sets[1]!.id);
  const forSet1 = news.filter((n) => n.setId === sets[0]!.id).length;
  assert.equal(forSet1, 2);
  assert.equal(news.some((n) => n.setId === sets[1]!.id), false);
  // Session volume 1025 beats 1000: gold for the session total, in the same batch as the tick
  // that pushed it there, so the two make one notice.
  assert.ok(news.some((n) => n.setId === null && n.medals[0]!.metric === 'session_volume'));
  assert.ok(batches.every((b) => b.filter((n) => n.setId !== null).length <= 1));
  // Unticking set 1 re-ranks set 2 (100 × 5 is now the day's best) quietly: no news for it.
  const before = news.length;
  active.actions.resetSet(e.id, sets[0]!.id);
  assert.equal(news.length, before, 'a re-rank caused by an untick makes no news');
  active.actions.completeSet(e.id, sets[0]!.id);
  const done = finish();
  assert.deepEqual(
    done.records.map((r) => [r.kind, r.rank, r.setId === null ? 'session' : r.setId === sets[0]!.id ? 'set1' : 'other']).sort(),
    [['e1rm', 1, 'set1'], ['heaviest', 1, 'set1'], ['session_volume', 1, 'session'], ['set_volume', 1, 'set1']],
  );
  assert.equal(live.getState().workoutId, null, 'nothing live once it finished');
  assert.ok(resets() >= 1, 'finishing clears the notices');
});

test('live medals: finishing through the live boards stores what a fresh ranking gives, body mass included', () => {
  const dipFacts = { name: 'Dip', metrics: ['added_load', 'reps'], bodyFraction: 0.9, setTypes: ['main'], defaults: {} };
  const db = testDb();
  const library = { get: (id: string) => (id === 'cat-dip' ? (dipFacts as never) : undefined), prefs: () => new Map() };
  const templates = createTemplateStore(db, { uuid: randomUUID, kick: () => {}, now: tick });
  const live = createLiveRecords(db, library);
  const active = createActiveWorkoutStore(db, { kick: () => {} }, library, { uuid: randomUUID, now: tick, rank: live.ranksFor });
  active.subscribe((s) => live.update(s.workout));
  db.subscribe(['workouts'], () => live.update(active.getState().workout));
  const dip: TemplateExercise = {
    id: randomUUID(), exerciseId: 'cat-dip', name: 'Dip', metrics: ['added_load', 'reps'], setTypes: ['main'], display: {}, note: '',
    sets: Array.from({ length: 2 }, () => ({ id: randomUUID(), type: 'main' as const, values: { added_load: 10, reps: 8 }, restSec: null, note: '', doneAt: null })),
  };
  templates.editor.actions.open(null, { name: 'Dips', note: '', exercises: [dip] });
  const saved = templates.editor.actions.save();
  assert.ok(saved.ok);
  const session = (loads: number[]) => {
    active.actions.start(saved.template);
    live.setBodyMass(80, active.getState().workout);
    const e = active.getState().workout!.exercises[0]!;
    e.sets.forEach((s, i) => active.actions.setValue(e.id, s.id, 'added_load', loads[i]!));
    for (const s of e.sets) active.actions.completeSet(e.id, s.id);
    const ranks = live.getState().ranks;
    active.actions.rename('Dips');
    return { done: active.actions.finish(80)!, ranks };
  };
  session([10, 10]);
  const { done, ranks } = session([15, 12.5]);
  assert.ok(done.records.length > 0, 'a heavier session earns medals');
  const fresh = rankAgainstLog(db, library, done, 80);
  const key = (r: { kind: string; rank: number; setId: string | null; value: number }) => `${r.kind}|${r.rank}|${r.setId}|${r.value}`;
  assert.deepEqual(done.records.map(key).sort(), fresh.records.map(key).sort());
  assert.ok(ranks, 'the live ranks existed before finishing');
  // Body mass counts: the best set's e1RM uses 0.9 × 80 + 15 kg, not 15 kg alone.
  const e1 = done.records.find((r) => r.kind === 'e1rm');
  assert.ok(e1 && e1.value > 80, `e1RM includes body mass (got ${e1?.value})`);
});
