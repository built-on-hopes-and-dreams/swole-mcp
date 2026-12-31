import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { WEEKDAYS } from '@swole/shared';
import { formFromRoutine, giveDays, placed, daysLabel, REMINDER_TIMES, reminderLabel, routineFromForm } from './form';

const A = randomUUID();
const B = randomUUID();
const base = { id: randomUUID(), timeZone: 'Asia/Kolkata', createdAt: '2026-12-14T00:00:00.000Z' };
const now = Date.parse('2026-12-14T10:00:00.000Z');

test('a new form starts today, eight weeks long, and round-trips', () => {
  const f = formFromRoutine(null, '2026-12-14');
  assert.equal(f.startDate, '2026-12-14');
  assert.equal(f.endDate, '2027-02-07');
  const r = routineFromForm({ ...f, name: ' PPL ', weekly: { mon: A, thu: B }, reminder: '07:00' }, base, now);
  assert.ok(r.ok);
  assert.equal(r.routine.name, 'PPL');
  assert.deepEqual(r.routine.schedule, { kind: 'weekly', days: { mon: A, thu: B } });
  assert.deepEqual(r.routine.reminder, { time: '07:00' });
  assert.deepEqual(formFromRoutine(r.routine, '2026-12-20').weekly, { mon: A, thu: B });
});

test('problems come back in words the screen shows', () => {
  const f = { ...formFromRoutine(null, '2026-12-14'), name: 'X' };
  const problem = (over: Partial<typeof f>) => {
    const r = routineFromForm({ ...f, ...over }, base, now);
    return r.ok ? null : r.problem;
  };
  assert.equal(problem({}), 'no-days');
  assert.equal(problem({ name: ' ', weekly: { mon: A } }), 'no-name');
  assert.equal(problem({ kind: 'rotation', rotationDays: ['mon'] }), 'no-templates');
  assert.equal(problem({ weekly: { mon: A }, endDate: '2026-12-01' }), 'ends-before-start');
  assert.equal(problem({ weekly: { mon: A }, startDate: null }), 'no-start');
  assert.equal(problem({ weekly: { mon: A }, endDate: null }), 'no-end');
  assert.equal(problem({ weekly: { mon: A }, ends: 'open', missedPolicy: 'carry-extend' }), 'open-carry-extend');
  assert.equal(problem({ weekly: { mon: A }, ends: 'open', endDate: '2026-12-01' }), null, 'an open routine ignores the hidden end date');
});

test('rotation keeps the sequence order and days in week order', () => {
  const f = { ...formFromRoutine(null, '2026-12-14'), name: 'R', kind: 'rotation' as const, rotationDays: ['fri', 'mon'] as ('fri' | 'mon')[], sequence: [B, A, B] };
  const r = routineFromForm(f, base, now);
  assert.ok(r.ok);
  assert.deepEqual(r.routine.schedule, { kind: 'rotation', days: ['mon', 'fri'], sequence: [B, A, B] });
});

test('an edit keeps the plan fields of the routine it edits', () => {
  const r1 = routineFromForm({ ...formFromRoutine(null, '2026-12-14'), name: 'X', weekly: { mon: A } }, base, now);
  assert.ok(r1.ok);
  const edited = { ...r1.routine, planFrom: '2026-12-20', history: [{ date: '2026-12-14', templateId: A, status: 'done' as const }] };
  const r2 = routineFromForm({ ...formFromRoutine(edited, '2026-12-20'), name: 'Y' }, edited, now + 1000);
  assert.ok(r2.ok);
  assert.equal(r2.routine.planFrom, '2026-12-20');
  assert.equal(r2.routine.history.length, 1);
  assert.equal(r2.routine.createdAt, base.createdAt);
});

test('reminder times', () => {
  assert.equal(REMINDER_TIMES[0], '05:00');
  assert.equal(REMINDER_TIMES.at(-1), '23:45');
  assert.equal(reminderLabel('07:30'), '7:30 AM');
  assert.equal(reminderLabel('12:00'), '12:00 PM');
  assert.equal(reminderLabel('18:15'), '6:15 PM');
});

test('days get a template together, and one opened as its own is left on just those given it again', () => {
  const week = giveDays(giveDays({}, ['mon', 'thu'], A), ['fri'], B);
  assert.deepEqual(week, { mon: A, thu: A, fri: B });
  assert.deepEqual(giveDays(week, ['thu'], B), { mon: A, thu: B, fri: B });
  assert.deepEqual(giveDays(week, ['mon', 'fri'], null), { thu: A });
  assert.deepEqual(giveDays(week, ['mon'], A), week, 'a day alone says nothing about the others');
  assert.deepEqual(giveDays(week, ['mon', 'sat'], A, A), { mon: A, fri: B, sat: A });
  assert.deepEqual(giveDays(week, ['mon'], B, A), { mon: B, thu: A, fri: B });
});

test('a week says each template once with its days', () => {
  assert.deepEqual(placed({ fri: B, thu: A, mon: A }), [{ id: A, days: ['mon', 'thu'] }, { id: B, days: ['fri'] }]);
  assert.equal(daysLabel(['thu', 'mon']), 'Mon, Thu');
  assert.equal(daysLabel(['sun']), 'Sunday');
  assert.equal(daysLabel(WEEKDAYS), 'Every day');
});
