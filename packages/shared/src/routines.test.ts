import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { addDays, dateKeyAt, dateKeySchema, epochAt, isTimeZone, weekdayOf } from './calendar.ts';
import {
  doneOccurrences,
  nextWorkouts,
  planRoutineReminders,
  REMINDER_LIMIT,
  replanRoutine,
  resolveRoutine,
  routineOverview,
  routineProblem,
  routineProgress,
  routineReminderId,
  routineSchema,
  routineTemplateIds,
  trainingDays,
  type Routine,
} from './routines.ts';
import { workoutSchema } from './workout.ts';

const A = randomUUID();
const B = randomUUID();
const C = randomUUID();
const at = '2026-12-01T10:00:00.000Z';

/** Mon A, Wed B, Fri C, 7–20 Dec 2026 (7 Dec is a Monday): six workouts. */
const base = (o: Partial<Routine> = {}): Routine =>
  routineSchema.parse({
    id: randomUUID(),
    name: 'Three day',
    schedule: { kind: 'weekly', days: { mon: A, wed: B, fri: C } },
    startDate: '2026-12-07',
    endDate: '2026-12-20',
    timeZone: 'Asia/Kolkata',
    createdAt: at,
    updatedAt: at,
    ...o,
  });

const done = (...pairs: [number, string][]) => new Map(pairs);
const brief = (r: ReturnType<typeof resolveRoutine>) => r.occurrences.map((o) => `${o.occurrence}:${o.date ?? '-'}:${o.status}`);

test('calendar days: weekdays, month and year ends, real days only', () => {
  assert.equal(weekdayOf('2026-12-14'), 'mon');
  assert.equal(weekdayOf('2027-01-03'), 'sun');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(dateKeySchema.safeParse('2026-02-30').success, false);
  assert.equal(dateKeySchema.safeParse('2026-02-28').success, true);
  assert.equal(isTimeZone('Asia/Kolkata'), true);
  assert.equal(isTimeZone('Mars/Olympus'), false);
});

test('an instant falls on the day of its own zone, and a local time maps back across clock changes', () => {
  // 19:00 UTC on the 13th is 00:30 on the 14th in India.
  assert.equal(dateKeyAt(Date.parse('2026-12-13T19:00:00Z'), 'Asia/Kolkata'), '2026-12-14');
  assert.equal(dateKeyAt(Date.parse('2026-12-13T19:00:00Z'), 'America/New_York'), '2026-12-13');
  assert.equal(new Date(epochAt('2026-12-14', 7 * 60 + 30, 'Asia/Kolkata')).toISOString(), '2026-12-14T02:00:00.000Z');
  // New York, 8 Mar 2026: 02:00 jumps to 03:00, so 02:30 doesn't exist and becomes 03:30 EDT.
  assert.equal(new Date(epochAt('2026-03-08', 150, 'America/New_York')).toISOString(), '2026-03-08T07:30:00.000Z');
  // 1 Nov 2026: 01:30 happens twice; the first (still EDT) is taken.
  assert.equal(new Date(epochAt('2026-11-01', 90, 'America/New_York')).toISOString(), '2026-11-01T05:30:00.000Z');
  assert.equal(new Date(epochAt('2026-11-02', 90, 'America/New_York')).toISOString(), '2026-11-02T06:30:00.000Z');
});

test('skip keeps every workout on its own day; the ones not done are skipped', () => {
  const r = base();
  const res = resolveRoutine(r, done([0, '2026-12-07'], [2, '2026-12-11']), '2026-12-14');
  assert.deepEqual(brief(res), [
    '0:2026-12-07:done',
    '1:2026-12-09:missed',
    '2:2026-12-11:done',
    '3:2026-12-14:due',
    '4:2026-12-16:upcoming',
    '5:2026-12-18:upcoming',
  ]);
  assert.equal(res.occurrences[3]!.templateId, A);
  const view = routineOverview(r, res, '2026-12-14');
  assert.deepEqual(view.counts, { done: 2, missed: 0, skipped: 1, ahead: 3, dropped: 0 });
  assert.equal(view.next?.occurrence, 3);
  assert.equal(view.state, 'running');
});

test('carry: a missed workout waits for the next training day, the rest move back, and what no longer fits drops off', () => {
  const r = base({ missedPolicy: 'carry' });
  const res = resolveRoutine(r, done([0, '2026-12-07']), '2026-12-14');
  assert.deepEqual(brief(res), ['0:2026-12-07:done', '1:2026-12-14:due', '2:2026-12-16:upcoming', '3:2026-12-18:upcoming', '4:-:dropped', '5:-:dropped']);
  // The waiting workout is B (Wednesday's), now on a Monday.
  assert.equal(res.occurrences[1]!.templateId, B);
  assert.deepEqual(
    res.missed.map((m) => `${m.date}:${m.occurrence}`),
    ['2026-12-09:1', '2026-12-11:1'],
  );
  const view = routineOverview(r, res, '2026-12-14');
  assert.deepEqual(view.counts, { done: 1, missed: 2, skipped: 0, ahead: 3, dropped: 2 });
});

test('carry-extend runs past the end date until every workout has a day', () => {
  const res = resolveRoutine(base({ missedPolicy: 'carry-extend' }), done([0, '2026-12-07']), '2026-12-14');
  assert.deepEqual(brief(res).slice(4), ['4:2026-12-21:upcoming', '5:2026-12-23:upcoming']);
});

test('under carry a workout done late takes the day it was done on, and one done today lets tomorrow go ahead', () => {
  const r = base({ missedPolicy: 'carry' });
  const late = resolveRoutine(r, done([0, '2026-12-07'], [1, '2026-12-10']), '2026-12-14');
  assert.deepEqual(brief(late).slice(0, 3), ['0:2026-12-07:done', '1:2026-12-10:done', '2:2026-12-14:due']);
  assert.deepEqual(late.missed.map((m) => m.date), ['2026-12-09', '2026-12-11']);
  const today = resolveRoutine(r, done([0, '2026-12-07'], [1, '2026-12-09'], [2, '2026-12-11'], [3, '2026-12-14']), '2026-12-14');
  assert.deepEqual(brief(today).slice(3), ['3:2026-12-14:done', '4:2026-12-16:upcoming', '5:2026-12-18:upcoming']);
});

test('a rotation walks its list on the chosen weekdays, round and round', () => {
  const r = base({ schedule: { kind: 'rotation', days: ['fri', 'mon', 'wed'], sequence: [A, B] } });
  const res = resolveRoutine(r, new Map(), '2026-12-07');
  assert.deepEqual(
    res.occurrences.map((o) => [o.date, o.templateId === A ? 'A' : 'B']),
    [
      ['2026-12-07', 'A'],
      ['2026-12-09', 'B'],
      ['2026-12-11', 'A'],
      ['2026-12-14', 'B'],
      ['2026-12-16', 'A'],
      ['2026-12-18', 'B'],
    ],
  );
  assert.deepEqual(trainingDays(r), ['mon', 'wed', 'fri']);
  assert.deepEqual(routineTemplateIds(r), [A, B]);
});

test('only finished workouts started for the routine count, on the day they started in its zone, the first time', () => {
  const r = base();
  const w = (startedAt: string, occurrence: number, o: { routineId?: string; endedAt?: string | null } = {}) => ({
    startedAt,
    endedAt: o.endedAt === undefined ? startedAt : o.endedAt,
    scheduled: { routineId: o.routineId ?? r.id, occurrence },
  });
  const got = doneOccurrences(r, [
    w('2026-12-13T19:00:00.000Z', 3), // 00:30 on the 14th in India
    w('2026-12-15T05:00:00.000Z', 3), // again, later: the first one counts
    w('2026-12-09T05:00:00.000Z', 1, { endedAt: null }), // still running
    w('2026-12-07T05:00:00.000Z', 0, { routineId: randomUUID() }), // another routine
    { startedAt: '2026-12-07T05:00:00.000Z', endedAt: '2026-12-07T06:00:00.000Z', scheduled: null },
  ]);
  assert.deepEqual([...got], [[3, '2026-12-14']]);
});

test('a workout keeps the routine workout it was for through the schema; old workouts read as none', () => {
  const ref = { routineId: randomUUID(), occurrence: 4 };
  const w = { id: randomUUID(), name: 'Push', templateId: null, startedAt: at, endedAt: at, exercises: [], updatedAt: at };
  assert.equal(workoutSchema.parse(w).scheduled, null);
  assert.deepEqual(workoutSchema.parse({ ...w, scheduled: ref }).scheduled, ref);
});

test('what to train next covers overlapping routines, each in its own zone, today first', () => {
  const india = base({ name: 'India' });
  const ny = base({ name: 'NY', timeZone: 'America/New_York', schedule: { kind: 'weekly', days: { tue: C } } });
  // 05:00 UTC on Tue 15 Dec is 10:30 Tue in India and 00:00 Tue in New York.
  const now = Date.parse('2026-12-15T05:00:00Z');
  const next = nextWorkouts([india, ny], new Map(), now);
  assert.deepEqual(
    next.map((n) => `${n.routine.name}:${n.date}:${n.status}`),
    ['NY:2026-12-15:due', 'India:2026-12-16:upcoming'],
  );
  // 03:00 UTC: still Monday the 14th in New York, so NY's Tuesday is tomorrow there.
  const early = nextWorkouts([ny], new Map(), Date.parse('2026-12-15T03:00:00Z'));
  assert.equal(early[0]!.status, 'upcoming');
});

test('reminders cover two weeks at the routine time in its zone, skipping done, running, past and missing ones', () => {
  const r = base({ reminder: { time: '07:30' }, endDate: null });
  const names = new Map([
    [A, 'Push'],
    [B, 'Pull'],
  ]); // C (Friday) has no template any more
  const now = Date.parse('2026-12-14T03:00:00Z'); // 08:30 Monday in India: today's 07:30 has passed
  const list = planRoutineReminders({ routines: [r], done: new Map([[r.id, done([4, '2026-12-14'])]]), templateNames: names, now, inProgress: { routineId: r.id, occurrence: 5 } });
  const days = list.map((x) => dateKeyAt(x.fireAt, 'Asia/Kolkata'));
  // Occurrence 3 (today) is past its time; 4 is done (early); 5 is running.
  assert.deepEqual(days, ['2026-12-21', '2026-12-23', '2026-12-28']);
  assert.equal(new Date(list[0]!.fireAt).toISOString(), '2026-12-21T02:00:00.000Z');
  assert.equal(list[0]!.title, 'Push today');
  assert.equal(list[0]!.body, 'Three day');
  assert.equal(list[0]!.id, routineReminderId(r.id, 6));
  assert.ok(list.every((x) => x.fireAt > now && x.fireAt <= now + 15 * 86_400_000));
  // No reminder time, or an ended routine: nothing.
  assert.deepEqual(planRoutineReminders({ routines: [base()], done: new Map(), templateNames: names, now }), []);
  assert.deepEqual(planRoutineReminders({ routines: [{ ...r, endedAt: at }], done: new Map(), templateNames: names, now }), []);
});

test('reminders are capped, earliest first, across routines', () => {
  const daily = (name: string) => base({ name, reminder: { time: '06:00' }, endDate: null, schedule: { kind: 'rotation', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], sequence: [A] } });
  const list = planRoutineReminders({ routines: [daily('x'), daily('y'), daily('z')], done: new Map(), templateNames: new Map([[A, 'Push']]), now: Date.parse('2026-12-14T00:00:00Z') });
  assert.equal(list.length, REMINDER_LIMIT);
  assert.ok(list.every((x, i) => i === 0 || list[i - 1]!.fireAt <= x.fireAt));
  assert.equal(new Set(list.map((x) => x.id)).size, list.length);
});

test('an edit that moves no workout keeps the plan; a routine not started yet starts clean', () => {
  const r = base();
  const renamed = replanRoutine(r, { ...r, name: 'Renamed', reminder: { time: '06:00' } }, done([0, '2026-12-07']), '2026-12-14');
  assert.equal(renamed.planFrom, null);
  assert.deepEqual(renamed.history, []);
  const future = base({ startDate: '2027-01-04', endDate: null });
  const moved = replanRoutine(future, { ...future, schedule: { kind: 'weekly', days: { tue: A } } }, new Map(), '2026-12-14');
  assert.equal(moved.planFrom, null);
  assert.equal(replanRoutine(null, r, new Map(), '2026-12-14').planFrom, null);
});

test('editing the plan part way keeps what happened and lays the rest out from today', () => {
  const r = base();
  const next = { ...r, schedule: { kind: 'weekly' as const, days: { tue: B, thu: C } } };
  const edited = replanRoutine(r, next, done([0, '2026-12-07'], [2, '2026-12-11']), '2026-12-14');
  assert.equal(edited.planFrom, '2026-12-14');
  assert.deepEqual(
    edited.history.map((h) => `${h.date}:${h.status}`),
    ['2026-12-07:done', '2026-12-09:skipped', '2026-12-11:done'],
  );
  // The new plan counts from today, and old completions don't count under its numbering.
  const res = resolveRoutine(edited, done([0, '2026-12-07'], [2, '2026-12-11']), '2026-12-14');
  assert.deepEqual(brief(res), ['0:2026-12-15:upcoming', '1:2026-12-17:upcoming']);
  const view = routineOverview(edited, res, '2026-12-14');
  assert.deepEqual(view.counts, { done: 2, missed: 0, skipped: 1, ahead: 2, dropped: 0 });
  // Under doneOccurrences, workouts from before planFrom are left out too.
  assert.equal(doneOccurrences(edited, [{ startedAt: '2026-12-11T05:00:00Z', endedAt: '2026-12-11T06:00:00Z', scheduled: { routineId: r.id, occurrence: 0 } }]).size, 0);
});

test('a workout done today moves the new plan to tomorrow; carried misses stay missed; a second edit today keeps that', () => {
  const r = base({ missedPolicy: 'carry' });
  const next = { ...r, schedule: { kind: 'weekly' as const, days: { mon: A, tue: B } } };
  const edited = replanRoutine(r, next, done([0, '2026-12-07'], [1, '2026-12-14']), '2026-12-14');
  assert.equal(edited.planFrom, '2026-12-15');
  assert.deepEqual(
    edited.history.map((h) => `${h.date}:${h.status}`),
    ['2026-12-07:done', '2026-12-09:missed', '2026-12-11:missed', '2026-12-14:done'],
  );
  const again = replanRoutine(edited, { ...edited, schedule: { kind: 'weekly', days: { tue: B } } }, new Map(), '2026-12-14');
  assert.equal(again.planFrom, '2026-12-15');
  assert.equal(again.history.length, 4);
});

test('a workout done early for a later day goes into history on the day it was done', () => {
  // Tue 8 Dec: Wednesday's workout (occurrence 1) done early, then the plan is edited that evening.
  const r = base();
  const next = { ...r, schedule: { kind: 'weekly' as const, days: { thu: C, sat: A } } };
  const early = done([0, '2026-12-07'], [1, '2026-12-08']);
  const edited = replanRoutine(r, next, early, '2026-12-08');
  assert.equal(edited.planFrom, '2026-12-09');
  assert.deepEqual(
    edited.history.map((h) => `${h.date}:${h.templateId === B ? 'B' : 'A'}:${h.status}`),
    ['2026-12-07:A:done', '2026-12-08:B:done'],
  );
  // Its old number doesn't mark a workout of the new plan done.
  const w = { startedAt: '2026-12-08T05:00:00Z', endedAt: '2026-12-08T06:00:00Z', scheduled: { routineId: r.id, occurrence: 1 } };
  assert.equal(doneOccurrences(edited, [w]).size, 0);
  // Edited the next day instead: the new plan still counts from that day.
  const later = replanRoutine(r, next, early, '2026-12-09');
  assert.equal(later.planFrom, '2026-12-09');
  assert.ok(later.history.some((h) => h.date === '2026-12-08' && h.status === 'done'));
});

test('under carry only the first reminder names its workout', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const names = new Map([[A, 'Push'], [B, 'Pull'], [C, 'Legs']]);
  const carry = planRoutineReminders({ routines: [base({ missedPolicy: 'carry', reminder: { time: '07:00' } })], done: new Map(), templateNames: names, now });
  assert.deepEqual(carry.map((x) => x.title).slice(0, 3), ['Push today', 'Workout day', 'Workout day']);
  const skip = planRoutineReminders({ routines: [base({ reminder: { time: '07:00' } })], done: new Map(), templateNames: names, now });
  assert.deepEqual(skip.map((x) => x.title).slice(0, 3), ['Push today', 'Pull today', 'Legs today']);
});

test('an open routine keeps going and never drops a workout; an ended one has nothing ahead', () => {
  const open = base({ endDate: null, missedPolicy: 'carry' });
  const res = resolveRoutine(open, new Map(), '2026-12-14');
  assert.ok(res.occurrences.every((o) => o.status !== 'dropped'));
  assert.ok(res.occurrences.at(-1)!.date! >= '2027-04-01');
  const ended = { ...open, endedAt: '2026-12-14T03:00:00.000Z' };
  const view = routineOverview(ended, resolveRoutine(ended, new Map(), '2026-12-14'), '2026-12-14');
  assert.equal(view.next, null);
  assert.equal(view.state, 'finished');
  assert.deepEqual(nextWorkouts([ended], new Map(), Date.parse('2026-12-14T03:00:00Z')), []);
});

test('how far: the whole of a routine with an end, one week of an open one, and the week it starts when nothing is on this one', () => {
  const far = (r: Routine, was: Map<number, string>, today: string) => routineProgress(r, routineOverview(r, resolveRoutine(r, was, today), today), today);
  // Mon 7 done, Wed 9 not, today Fri 11.
  assert.deepEqual(far(base(), done([0, '2026-12-07']), '2026-12-11'), { span: 'whole', done: 1, of: 6, marks: [], week: null, total: 1, missed: 1, ends: '2026-12-20' });
  // Carried: the missed day is no workout of its own, and one falls off the end.
  assert.deepEqual(far(base({ missedPolicy: 'carry' }), done([0, '2026-12-07']), '2026-12-11'), { span: 'whole', done: 1, of: 6, marks: [], week: null, total: 1, missed: 1, ends: '2026-12-20' });
  assert.equal(far(base({ missedPolicy: 'carry-extend' }), done([0, '2026-12-07']), '2026-12-11').ends, '2026-12-21');
  const open = base({ endDate: null });
  assert.deepEqual(far(open, done([0, '2026-12-07']), '2026-12-11'), { span: 'week', done: 1, of: 3, marks: ['done', 'skipped', 'due'], week: '2026-12-07', total: 1, missed: 1, ends: null });
  assert.deepEqual(far(open, done([0, '2026-12-07'], [3, '2026-12-14']), '2026-12-15').marks, ['done', 'upcoming', 'upcoming']);
  // Not begun: the week it begins.
  const later = far(open, done(), '2026-12-01');
  assert.deepEqual([later.week, later.done, later.of], ['2026-12-07', 0, 3]);
  // Begun on a Saturday with nothing left this week.
  assert.equal(far(base({ endDate: null, startDate: '2026-12-12' }), done(), '2026-12-12').week, '2026-12-14');
  const ended = far({ ...open, endedAt: '2026-12-11T03:00:00.000Z' }, done([0, '2026-12-07']), '2026-12-15');
  // Friday's workout was not planned any more once it was ended that morning; Wednesday's was missed.
  assert.deepEqual([ended.span, ended.done, ended.of, ended.missed, ended.ends], ['whole', 1, 2, 1, '2026-12-11']);
  // Carried, and this week holds nothing but the day it was missed on: the week it moved to.
  const mondays = base({ endDate: null, missedPolicy: 'carry', schedule: { kind: 'weekly', days: { mon: A } } });
  assert.deepEqual([far(mondays, done(), '2026-12-08')].map((p) => [p.week, p.done, p.of, p.missed]), [['2026-12-14', 0, 1, 1]]);
});

test('the schema checks dates, zone and reminder time; a routine needs a name, days and templates', () => {
  assert.equal(routineSchema.safeParse({ ...base(), endDate: '2026-12-01' }).success, false);
  assert.equal(routineSchema.safeParse({ ...base(), timeZone: 'Nowhere/Land' }).success, false);
  assert.equal(routineSchema.safeParse({ ...base(), reminder: { time: '24:00' } }).success, false);
  assert.equal(routineSchema.safeParse({ ...base(), reminder: { time: '7:30' } }).success, false);
  assert.equal(routineProblem(base()), null);
  assert.equal(routineProblem({ ...base(), name: ' ' }), 'no-name');
  assert.equal(routineProblem({ ...base(), schedule: { kind: 'weekly', days: {} } }), 'no-days');
  assert.equal(routineProblem({ ...base(), schedule: { kind: 'rotation', days: ['mon'], sequence: [] } }), 'no-templates');
  const round = routineSchema.parse(JSON.parse(JSON.stringify(base({ planFrom: '2026-12-10', history: [{ date: '2026-12-08', templateId: A, status: 'done' }] }))));
  assert.equal(round.history.length, 1);
});
