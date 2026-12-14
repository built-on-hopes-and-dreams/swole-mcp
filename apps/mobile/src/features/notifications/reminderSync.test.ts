import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RoutineReminder } from '@swole/shared';
import { reminderDiff, reminderSig, staleShownReminders } from './reminderSync';

const r = (id: string, fireAt: number, title = 'Push today'): RoutineReminder => ({ id: `routine:x:${id}`, fireAt, routineId: 'x', occurrence: Number(id), title, body: 'PPL' });

test('schedules new, keeps same, replaces changed, cancels gone, ignores others', () => {
  const keep = r('1', 1000);
  const moved = r('2', 2000);
  const gone = r('3', 3000);
  const fresh = r('4', 4000);
  const scheduled = [
    { id: keep.id, sig: reminderSig(keep) },
    { id: moved.id, sig: reminderSig(moved) },
    { id: gone.id, sig: reminderSig(gone) },
    { id: 'other-thing', sig: null },
    { id: 'routine:x:9', sig: null },
  ];
  const d = reminderDiff(scheduled, [keep, { ...moved, fireAt: 2500 }, fresh]);
  assert.deepEqual(d.cancel.sort(), [moved.id, gone.id, 'routine:x:9'].sort());
  assert.deepEqual(d.schedule.map((x) => x.id), [moved.id, fresh.id]);
});

test('a renamed template replaces the reminder', () => {
  const a = r('1', 1000);
  const d = reminderDiff([{ id: a.id, sig: reminderSig(a) }], [{ ...a, title: 'Pull today' }]);
  assert.deepEqual(d.cancel, [a.id]);
  assert.equal(d.schedule.length, 1);
});

test('takes down shown reminders whose workout is done or started, or whose routine is gone', () => {
  const shown = ['routine:a:0', 'routine:a:1', 'routine:a:2', 'routine:gone:0', 'other', 'routine:bad'];
  const done = new Map([['a', new Map([[0, '2026-12-14']])]]);
  const stale = staleShownReminders(shown, new Set(['a']), done, { routineId: 'a', occurrence: 1 });
  assert.deepEqual(stale, ['routine:a:0', 'routine:a:1', 'routine:gone:0']);
});
