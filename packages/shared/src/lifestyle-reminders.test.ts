// Lifestyle reminders (X-11): only kinds turned on with a time, each day of the window at that time
// where the user is, nothing past, nothing already done (a weigh-in, the check-in, the day complete,
// every stack that doesn't log itself), the stack reminder naming what is left, soonest first, capped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REMINDERS } from './lifestyle-constants.ts';
import { lifestyleReminderId, parseLifestyleReminderId, planLifestyleReminders, reminderDone, type RemindersDone } from './lifestyle-reminders.ts';

const TZ = 'Asia/Kolkata';
// 06:00 in India on 20 Dec.
const NOW = Date.parse('2026-12-20T00:30:00.000Z');
const none: RemindersDone = { weighInDays: new Set(), checkinDays: new Set(), completeDays: new Set(), mealsLogged: new Map(), stacksLogged: new Map() };
const LUNCH = '6f0c1c3e-1b1a-4c55-9a0e-2b7f7e2f0a01';
const DINNER = '6f0c1c3e-1b1a-4c55-9a0e-2b7f7e2f0a02';
const stacks = [
  { id: 's1', name: 'Morning stack', autoLog: false },
  { id: 's2', name: 'Creatine', autoLog: true },
];

test('a turned-on kind fires every day of the window at its local time; off or timeless kinds never', () => {
  const r = planLifestyleReminders({
    reminders: [
      { kind: 'weigh_in', enabled: true, localTime: '07:00' },
      { kind: 'sleep_checkin', enabled: false, localTime: '08:00' },
      { kind: 'daily_stack', enabled: true, localTime: null },
    ],
    slots: [{ id: LUNCH, name: 'Lunch', reminderTime: null }],
    stacks,
    done: none,
    now: NOW,
    tz: TZ,
  });
  assert.equal(r.length, REMINDERS.horizonDays);
  assert.deepEqual(r[0], { id: 'lifestyle:weigh_in:2026-12-20', kind: 'weigh_in', slotId: null, day: '2026-12-20', fireAt: Date.parse('2026-12-20T01:30:00.000Z'), title: 'Weigh in', body: 'Step on the scale before breakfast.' });
  assert.equal(r[r.length - 1]!.day, '2026-12-26');
});

test('a time already past today starts tomorrow; a day already done is left out', () => {
  const r = planLifestyleReminders({
    reminders: [
      { kind: 'sleep_checkin', enabled: true, localTime: '05:30' },
      { kind: 'weigh_in', enabled: true, localTime: '07:00' },
    ],
    slots: [],
    stacks,
    done: { ...none, weighInDays: new Set(['2026-12-20']) },
    now: NOW,
    tz: TZ,
  });
  const days = (k: string) => r.filter((x) => x.kind === k).map((x) => x.day);
  assert.equal(days('sleep_checkin')[0], '2026-12-21', '05:30 today has passed');
  assert.equal(days('weigh_in')[0], '2026-12-21', 'weighed in today');
  assert.ok(r.length <= REMINDERS.limit);
  assert.deepEqual(r, [...r].sort((a, b) => a.fireAt - b.fireAt || a.id.localeCompare(b.id)), 'soonest first');
});

test('the stack reminder names the stacks that don’t log themselves and are left; none left, none sent', () => {
  const plan = (s = stacks, done = none) => planLifestyleReminders({ reminders: [{ kind: 'daily_stack', enabled: true, localTime: '09:00' }], slots: [], stacks: s, done, now: NOW, tz: TZ });
  assert.deepEqual([plan()[0]!.title, plan()[0]!.body], ['Take Morning stack', 'Morning stack']);
  const logged = plan(stacks, { ...none, stacksLogged: new Map([['2026-12-20', new Set(['s1'])]]) });
  assert.equal(logged[0]!.day, '2026-12-21');
  assert.equal(plan([{ id: 's2', name: 'Creatine', autoLog: true }]).length, 0, 'a stack that logs itself needs no reminder');
  const two = plan([...stacks, { id: 's3', name: 'Night stack', autoLog: false }]);
  assert.deepEqual([two[0]!.title, two[0]!.body], ['Take your stacks', 'Morning stack, Night stack']);
  assert.equal(reminderDone({ kind: 'daily_stack' }, '2026-12-20', none, []), true);
});

test('one meal reminder per slot with a time, at its own time, skipped once that slot has food or the day is complete', () => {
  const r = planLifestyleReminders({
    reminders: [],
    slots: [
      { id: LUNCH, name: 'Lunch', reminderTime: '13:30' },
      { id: DINNER, name: 'Dinner', reminderTime: '21:00' },
      { id: '6f0c1c3e-1b1a-4c55-9a0e-2b7f7e2f0a03', name: 'Snacks', reminderTime: null },
    ],
    stacks,
    done: { ...none, mealsLogged: new Map([['2026-12-20', new Set([LUNCH])]]), completeDays: new Set(['2026-12-21']) },
    now: NOW,
    tz: TZ,
  });
  const of = (slot: string) => r.filter((x) => x.slotId === slot);
  assert.equal(of(LUNCH)[0]!.day, '2026-12-22', 'lunch logged today, the 21st complete');
  assert.ok(!r.some((x) => x.day === '2026-12-21'), 'the 21st is complete: no meal reminder');
  assert.equal(of(DINNER)[0]!.day, '2026-12-20');
  assert.equal(of(DINNER)[0]!.fireAt, Date.parse('2026-12-20T15:30:00.000Z'), '21:00 in India');
  assert.deepEqual([of(DINNER)[0]!.title, of(DINNER)[0]!.id], ['Log Dinner', `lifestyle:meal:${DINNER}:2026-12-20`]);
  assert.equal(r.filter((x) => x.kind === 'meal').every((x) => x.slotId === LUNCH || x.slotId === DINNER), true, 'a slot without a time has none');
});

test('ids carry the kind (or the meal slot) and day; other ids are not ours', () => {
  assert.deepEqual(parseLifestyleReminderId(lifestyleReminderId({ kind: 'weigh_in' }, '2026-12-20')), { kind: 'weigh_in', day: '2026-12-20' });
  assert.deepEqual(parseLifestyleReminderId(lifestyleReminderId({ kind: 'meal', slotId: LUNCH }, '2026-12-20')), { kind: 'meal', slotId: LUNCH, day: '2026-12-20' });
  assert.equal(parseLifestyleReminderId('routine:abc:1'), null);
  assert.equal(parseLifestyleReminderId('lifestyle:nap:2026-12-20'), null);
  assert.equal(parseLifestyleReminderId('lifestyle:meal_logging:2026-12-20'), null);
  assert.equal(parseLifestyleReminderId('lifestyle:meal:not-a-slot:2026-12-20'), null);
});
