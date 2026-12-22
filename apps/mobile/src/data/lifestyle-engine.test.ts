// The phone runs every new diet, body and sleep command itself (the shared handlers on the engine's
// local transaction), against the catalogue made from the food pack, and queues each for push.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { testEngine } from '../../test/node-sqlite';
import { consentTo } from '../../test/lifestyle-kit';

const OWNER = '00000000-0000-4000-8000-00000000ab01';
const PACK = join(import.meta.dirname, '../../assets/foods/food-pack.db');

test('diet, body and sleep commands run on the phone and queue for push', async () => {
  const now = new Date('2026-12-19T16:00:00.000Z');
  const { engine, sql } = testEngine(OWNER, { packs: [{ path: PACK, domain: 'foods' }], now: () => now });
  // The account's manual source, as the first sync brings it (the server makes it with the account).
  sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'manual', NULL, 'Manual', 1, 1)`, OWNER, randomUUID());
  consentTo(sql, OWNER);
  const run = async (name: string, input: unknown) => (await engine.run(name, input)).output as Record<string, unknown>;
  await run('log_food', { at: '2026-12-19T13:05:00+05:30', items: [{ foodId: 'f-in-roti', amount: 80 }, { quick: { label: 'Chai', values: { energy_j: 300_000 } } }] });
  const recipe = (await run('create_food', { kind: 'recipe', name: 'My dal', ingredients: [{ foodId: 'f-in-masoor-dal', amount: 300 }, { foodId: 'f-cnf-7829', amount: 10 }], yieldG: 310 })) as { food: { id: string } };
  await run('log_food', { at: '2026-12-19T20:00:00+05:30', items: [{ foodId: recipe.food.id, amount: 200 }] });
  await run('log_water', { at: '2026-12-19T10:00:00+05:30', volumeM3: 0.00025 });
  await run('set_day_status', { day: '2026-12-19', utcOffsetMin: 330, complete: true });
  await run('log_body_fat', { at: '2026-12-19T08:00:00+05:30', fraction: 0.18, method: 'scale' });
  await run('log_measurements', { at: '2026-12-19T08:05:00+05:30', readings: [{ siteId: 'waist_navel', lengthM: 0.84 }] });
  await run('log_sleep', { startAt: '2026-12-18T23:30:00+05:30', endAt: '2026-12-19T07:00:00+05:30' });
  await run('log_sleep_checkin', { at: '2026-12-19T08:30:00+05:30', rested: 3, quality: 4 });
  const n = (t: string) => sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM main."${t}" WHERE owner_id = ?`, OWNER)!.n;
  assert.equal(n('food_entries'), 3);
  assert.equal(n('meal_slots'), 4, 'the default slots, made on first use');
  assert.equal(n('foods'), 1);
  assert.equal(n('recipe_ingredients'), 2);
  assert.equal(n('water_entries'), 1);
  assert.equal(n('body_fat_readings'), 1);
  assert.equal(n('circumference_readings'), 1);
  assert.equal(n('sleep_sessions'), 1);
  assert.equal(n('sleep_checkins'), 1);
  const day = (await run('get_day', { day: '2026-12-19' })) as { entries: unknown[]; totals: { nutrient: string; total: number }[] };
  assert.equal(day.entries.length, 3);
  assert.ok(day.totals.find((t) => t.nutrient === 'energy_j')!.total > 300_000);
  const outbox = sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM main._pending')!.n;
  assert.ok(outbox >= 9, `queued ${outbox}`);
});
