// Lifestyle reminders planned from a real phone store (X-11): settings turned on through
// update_lifestyle_settings, today's weigh-in and check-in leaving today out, the stack reminder
// naming the stack not yet logged, and a shown reminder judged stale once its thing is done or the
// kind is turned off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { supplements } from '../diet/lists';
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
      { kind: 'meal_logging', enabled: false, localTime: '21:00' },
    ],
  });
  return engine;
}

test('turned-on kinds each day of the window; the meal reminder stays off; no stacks, no stack reminder', async () => {
  const engine = await aPhone();
  const { planned, on } = lifestylePlan(engine, TZ);
  assert.deepEqual([...on].sort(), ['daily_stack', 'sleep_checkin', 'weigh_in']);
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
  assert.equal(p.done('weigh_in', '2026-12-20'), true);
  assert.equal(p.done('weigh_in', '2026-12-21'), false);
  assert.equal(reminderInputs(engine, '2026-12-20', '2026-12-20').done.stacksLogged.get('2026-12-20')?.has(stackId), true);
});

test('without the health-data consent only the weigh-in reminder stays', async () => {
  const engine = await aPhone();
  await engine.run('withdraw_consent', { purpose: 'health_data' });
  const { planned, on } = lifestylePlan(engine, TZ);
  assert.deepEqual([...on], ['weigh_in']);
  assert.ok(planned.length > 0 && planned.every((p) => p.kind === 'weigh_in'));
});
