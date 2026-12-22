import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RoutineReminder } from '@swole/shared';
import { createClearGate, reminderDiff, reminderSig, staleShownLifestyle, staleShownReminders } from './reminderSync';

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
  const d = reminderDiff(scheduled, [keep, { ...moved, fireAt: 2500 }, fresh], 'routine:');
  assert.deepEqual(d.cancel.sort(), [moved.id, gone.id, 'routine:x:9'].sort());
  assert.deepEqual(d.schedule.map((x) => x.id), [moved.id, fresh.id]);
});

test('a renamed template replaces the reminder', () => {
  const a = r('1', 1000);
  const d = reminderDiff([{ id: a.id, sig: reminderSig(a) }], [{ ...a, title: 'Pull today' }], 'routine:');
  assert.deepEqual(d.cancel, [a.id]);
  assert.equal(d.schedule.length, 1);
});

test('takes down shown reminders whose workout is done or started, or whose routine is gone', () => {
  const shown = ['routine:a:0', 'routine:a:1', 'routine:a:2', 'routine:gone:0', 'other', 'routine:bad'];
  const done = new Map([['a', new Map([[0, '2026-12-14']])]]);
  const stale = staleShownReminders(shown, new Set(['a']), done, { routineId: 'a', occurrence: 1 });
  assert.deepEqual(stale, ['routine:a:0', 'routine:a:1', 'routine:gone:0']);
});

test('lifestyle reminders: one family never touches the other', () => {
  const life = { id: 'lifestyle:weigh_in:2026-12-20', fireAt: 1000, title: 'Weigh in', body: '' };
  const d = reminderDiff([{ id: 'routine:x:1', sig: null }, { id: 'lifestyle:sleep_checkin:2026-12-20', sig: null }], [life], 'lifestyle:');
  assert.deepEqual(d.cancel, ['lifestyle:sleep_checkin:2026-12-20']);
  assert.deepEqual(d.schedule.map((x) => x.id), [life.id]);
});

test('takes down shown lifestyle reminders once done that day or turned off (a meal slot’s by its own switch)', () => {
  const LUNCH = '6f0c1c3e-1b1a-4c55-9a0e-2b7f7e2f0a01';
  const DINNER = '6f0c1c3e-1b1a-4c55-9a0e-2b7f7e2f0a02';
  const shown = [
    'lifestyle:weigh_in:2026-12-20',
    'lifestyle:weigh_in:2026-12-21',
    'lifestyle:sleep_checkin:2026-12-20',
    `lifestyle:meal:${LUNCH}:2026-12-20`,
    `lifestyle:meal:${LUNCH}:2026-12-21`,
    `lifestyle:meal:${DINNER}:2026-12-21`,
    'routine:a:0',
    'lifestyle:bad',
  ];
  const stale = staleShownLifestyle(
    shown,
    (t) => t.kind === 'weigh_in' || (t.kind === 'meal' && t.slotId === LUNCH),
    (t, day) => (t.kind === 'weigh_in' || t.kind === 'meal') && day === '2026-12-20',
  );
  assert.deepEqual(stale, ['lifestyle:weigh_in:2026-12-20', 'lifestyle:sleep_checkin:2026-12-20', `lifestyle:meal:${LUNCH}:2026-12-20`, `lifestyle:meal:${DINNER}:2026-12-21`]);
});

test('a sign-out’s clear runs before the next user’s first scheduling: a late clear never wipes their reminders', async () => {
  const gate = createClearGate();
  const phone = new Set<string>();
  // The leaving user's planning is in flight when they sign out.
  let endPlanning!: () => void;
  const planning = new Promise<void>((r) => (endPlanning = r));
  phone.add('lifestyle:weigh_in:old');
  const out = gate.signOut([() => planning], async () => {
    for (const id of [...phone]) phone.delete(id);
  });
  // The next user signs in at once: their planning waits for the clear.
  const next = (async () => {
    await gate.ready();
    phone.add('lifestyle:weigh_in:new');
  })();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([...phone], ['lifestyle:weigh_in:old'], 'nothing scheduled while the clear waits');
  endPlanning();
  await out;
  await next;
  assert.deepEqual([...phone], ['lifestyle:weigh_in:new'], 'the old one cleared, the new one kept');
});
