/** A day of long values for the made-up lifter on the LOCAL stack, for tabs.mjs: a night typed in with no minutes awake, a food that lists little, targets, and two weigh-ins far apart. */
import { CONSENT_NOTICES } from '@swole/shared';
import { LIFTER } from './lifter.mjs';
import { member } from './member.mjs';

const m = await member(LIFTER, 'token?grant_type=password');
const now = Date.now() - 60_000;
const at = (ms) => new Date(ms).toISOString();
const day = (ms) => at(ms).slice(0, 10);
const H = 3_600_000;
// Woken at 5:40 today, or just now when that is still to come.
const woke = Math.min(Date.parse(`${day(now)}T05:40:00Z`), now);
const target = { energyJ: 2532 * 4184, proteinG: 136, fatG: 70, carbohydrateG: 339, fibreG: 35, waterM3: 0.004 };
await m.push(
  ['give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version }],
  ['log_weight', { massKg: 67.9, at: at(now - 24 * H) }],
  ['log_weight', { massKg: 80, at: at(now) }],
  ['log_sleep', { startAt: at(woke - 5 * H - 10 * 60_000), endAt: at(woke) }],
  ['log_food', { at: at(now), items: [{ quick: { label: 'Fried snack', values: { energy_j: 121 * 4184, fat_g: 13 } } }] }],
  ['set_nutrition_plan', { effectiveFrom: day(now), phase: 'maintain', rateKgPerWeek: 0, targets: { training: target, rest: target, fasting: target } }],
);
