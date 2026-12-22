// Lifestyle reminders planned from a real phone store (X-11): settings turned on through
// update_lifestyle_settings, today's weigh-in and check-in leaving today out, the stack reminder
// naming the stack not yet logged, and a shown reminder judged stale once its thing is done or the
// kind is turned off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { supplements } from '../diet/lists';
import { REMINDER_KINDS, type ReminderTarget } from '@swole/shared';
import { lifestylePlan, reminderInputs } from './lifestylePlan';

const TZ = 'Asia/Kolkata';
// 06:00 on 20 Dec in India.
const NOW = new Date('2026-12-20T00:30:00.000Z');

async function aPhone() {
  const t = lifestyleEngine({ now: () => NOW });
  const { engine } = t;
  await engine.run('update_lifestyle_settings', {
    reminders: [
      { kind: 'weigh_in', enabled: true, localTime: '07:00' },
      { kind: 'sleep_checkin', enabled: true, localTime: '08:00' },
      { kind: 'daily_stack', enabled: true, localTime: '09:00' },
    ],
  });
  return engine;
}

const kinds = (on: (t: ReminderTarget) => boolean) => REMINDER_KINDS.filter((kind) => on({ kind }));

test('turned-on kinds each day of the window; no meal slot reminder until one is set; no stacks, no stack reminder', async () => {
  const engine = await aPhone();
  const { planned, on } = lifestylePlan(engine, TZ);
  assert.deepEqual(kinds(on).sort(), ['daily_stack', 'sleep_checkin', 'weigh_in']);
  assert.deepEqual(new Set(planned.map((p) => p.kind)), new Set(['weigh_in', 'sleep_checkin']));
  assert.equal(planned[0]!.id, 'lifestyle:weigh_in:2026-12-20');
});

test('done today leaves today out: a weigh-in, the check-in, the stack logged', async () => {
  const engine = await aPhone();
  const supp = supplements(engine.sql, engine.owner)[0]!;
  await engine.run('log_food', { at: '2026-12-20T05:50:00.000+05:30', items: [{ foodId: supp.id, amount: 1 }] }); // makes the slots real
  const slotId = String(engine.read('meal_slots', {}, [['position', 'asc']])[0]!.id);
  await engine.run('create_stack', { name: 'Morning', items: [{ foodId: supp.id, amount: 1 }], mealSlotId: slotId, localTime: null, autoLog: false });
  let p = lifestylePlan(engine, TZ);
  const stack = p.planned.find((x) => x.kind === 'daily_stack')!;
  assert.deepEqual([stack.day, stack.title], ['2026-12-20', 'Take Morning']);
  await engine.run('log_weight', { massKg: 80, at: '2026-12-20T05:55:00.000+05:30', method: 'manual', note: '' });
  await engine.run('log_sleep_checkin', { at: '2026-12-20T05:56:00.000+05:30', rested: 4, quality: 4, tags: [] });
  const stackId = String(engine.read('daily_stacks', {})[0]!.id);
  await engine.run('log_stack', { stackId, at: '2026-12-20T05:57:00.000+05:30' });
  p = lifestylePlan(engine, TZ);
  assert.ok(!p.planned.some((x) => x.day === '2026-12-20'), 'nothing left to ask today');
  assert.equal(p.done({ kind: 'weigh_in' }, '2026-12-20'), true);
  assert.equal(p.done({ kind: 'weigh_in' }, '2026-12-21'), false);
  assert.equal(reminderInputs(engine, '2026-12-20', '2026-12-20').done.stacksLogged.get('2026-12-20')?.has(stackId), true);
});

test('without the health-data consent only the weigh-in reminder stays', async () => {
  const engine = await aPhone();
  await engine.run('withdraw_consent', { purpose: 'health_data' });
  const { planned, on } = lifestylePlan(engine, TZ);
  assert.deepEqual(kinds(on), ['weigh_in']);
  assert.ok(planned.length > 0 && planned.every((p) => p.kind === 'weigh_in'));
});

test('meal logging: one reminder per meal slot at its own time (the starting slots too), off again with null, skipped once that slot has food', async () => {
  const engine = await aPhone();
  // The day view's starting slots, before any is made: setting one's reminder makes them.
  const shown = ((await engine.query('get_day', { day: '2026-12-20' })).output as { mealSlots: { id: string; name: string; usualTime: string | null }[] }).mealSlots;
  const lunch = shown.find((s) => s.name === 'Lunch')!;
  const dinner = shown.find((s) => s.name === 'Dinner')!;
  await engine.run('set_meal_reminder', { mealSlotId: lunch.id, reminderTime: lunch.usualTime });
  await engine.run('set_meal_reminder', { mealSlotId: dinner.id, reminderTime: '21:15' });
  let p = lifestylePlan(engine, TZ);
  const meals = p.planned.filter((x) => x.kind === 'meal');
  assert.deepEqual(
    meals.filter((x) => x.day === '2026-12-20').map((x) => [x.slotId, x.title, x.id]),
    [
      [lunch.id, 'Log Lunch', `lifestyle:meal:${lunch.id}:2026-12-20`],
      [dinner.id, 'Log Dinner', `lifestyle:meal:${dinner.id}:2026-12-20`],
    ],
  );
  assert.equal(meals.find((x) => x.slotId === dinner.id)!.fireAt, Date.parse('2026-12-20T15:45:00.000Z'), '21:15 in India');
  assert.ok(p.on({ kind: 'meal', slotId: lunch.id }));
  // Food in the lunch slot today (logged early): today's lunch reminder goes, dinner's stays.
  await engine.run('log_food', { at: '2026-12-20T05:40:00.000+05:30', mealSlotId: lunch.id, items: [{ quick: { label: 'Thali', values: { energy_j: 2_500_000 } } }] });
  p = lifestylePlan(engine, TZ);
  assert.ok(!p.planned.some((x) => x.slotId === lunch.id && x.day === '2026-12-20'));
  assert.ok(p.planned.some((x) => x.slotId === dinner.id && x.day === '2026-12-20'));
  assert.equal(p.done({ kind: 'meal', slotId: lunch.id }, '2026-12-20'), true);
  // Renaming or reordering the slots keeps each one's reminder.
  const real = engine.aggregates('meal_slot', { archived_at: null }, [['position', 'asc']]).map((x) => x.value);
  await engine.run('update_meal_slots', { slots: [...real].reverse().map((s) => ({ id: s.id, name: s.name === 'Lunch' ? 'Midday' : s.name, usualTime: s.usualTime })) });
  assert.equal(engine.aggregate('meal_slot', { id: lunch.id })!.value.reminderTime, '13:00');
  // Off again.
  await engine.run('set_meal_reminder', { mealSlotId: dinner.id, reminderTime: null });
  p = lifestylePlan(engine, TZ);
  assert.ok(!p.planned.some((x) => x.slotId === dinner.id));
  assert.equal(p.on({ kind: 'meal', slotId: dinner.id }), false);
});
