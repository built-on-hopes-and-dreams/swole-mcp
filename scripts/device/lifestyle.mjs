/** Four weeks of food, water, sleep and body for the made-up lifter, so the Lifestyle screens have something to show (`[command, input]`, in order). */
import { CONSENT_NOTICES } from '@swole/shared';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function lifestyleOf(now) {
  /** `hh:mm` of the day `days` ago, or now when that is still to come. */
  const at = (days, time) => {
    const d = new Date(now.getTime() - days * DAY).toISOString().slice(0, 10);
    return new Date(Math.min(Date.parse(`${d}T${time}:00.000Z`), now.getTime() - 60_000)).toISOString();
  };
  const day = (days) => new Date(now.getTime() - days * DAY).toISOString().slice(0, 10);
  const meal = (label, kcal, protein_g, carbohydrate_g, fat_g, fibre_g) => ({ quick: { label, values: { energy_j: kcal * 4184, protein_g, carbohydrate_g, fat_g, fibre_g } } });
  const target = (kcal, proteinG, fatG, carbohydrateG) => ({ energyJ: kcal * 4184, proteinG, fatG, carbohydrateG, fibreG: 35, waterM3: 0.003 });
  const out = [
    ['give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version }],
    ['update_lifestyle_settings', { glassM3: 0.00025, bottleM3: 0.00075, sleepNeedS: 8 * 3600, stepTarget: 10_000, measurementCadenceDays: 14, trackedMeasurements: [{ kind: 'waist_navel', side: 'none', pose: 'none' }, { kind: 'chest', side: 'none', pose: 'none' }] }],
  ];
  // Targets need a weigh-in from before they start.
  const plan = ['set_nutrition_plan', { effectiveFrom: day(27), phase: 'maintain', rateKgPerWeek: 0, targets: { training: target(2700, 150, 80, 340), rest: target(2400, 150, 80, 270), fasting: target(2400, 150, 80, 270) } }];
  for (let d = 27; d >= 0; d--) {
    if (d % 2 === 0) out.push(['log_weight', { massKg: Math.round((79.6 - (27 - d) * 0.045 + Math.sin(d) * 0.3) * 10) / 10, at: at(d, '06:40') }]);
    const awake = 600 + (d % 4) * 300;
    out.push(['log_sleep', { startAt: at(d + 1, d % 3 ? '22:50' : '23:35'), endAt: at(d, d % 3 ? '06:20' : '06:45'), inBedAt: at(d + 1, '22:30'), awakeS: awake }]);
    out.push(['log_sleep_checkin', { at: at(d, '06:50'), rested: 3 + (d % 3 === 1 ? 1 : 0), quality: 3 + (d % 2) }]);
    if (d > 9) continue;
    out.push(['log_food', { at: at(d, '08:00'), items: [meal('Oats with whey and banana', 520, 38, 68, 10, 9)] }]);
    out.push(['log_food', { at: at(d, '13:00'), items: [meal('Two rotis, dal and curd', 560, 26, 82, 13, 14), meal('Paneer bhurji', 320, 21, 8, 23, 2)] }]);
    for (const time of ['07:30', '09:30', '11:00', '12:30', '14:00']) out.push(['log_water', { glasses: 1, at: at(d, time) }]);
    // Yesterday goes past its targets, so that shows too.
    if (d === 1) out.push(['log_food', { at: at(d, '16:00'), items: [meal('Biryani at a wedding', 900, 35, 110, 34, 5)] }]);
    if (d > 0) out.push(['log_food', { at: at(d, '20:00'), items: [meal('Chicken curry with rice', 760, 52, 88, 20, 7)] }]);
  }
  out.push(plan);
  out.push(['log_body_fat', { fraction: 0.172, method: 'bia', at: at(12, '07:00') }], ['log_body_fat', { fraction: 0.168, method: 'bia', at: at(1, '07:00') }]);
  out.push(['log_measurements', { readings: [{ kind: 'waist_navel', value: 0.84 }, { kind: 'chest', value: 1.01 }], at: at(15, '07:00') }]);
  out.push(['log_measurements', { readings: [{ kind: 'waist_navel', value: 0.832 }, { kind: 'chest', value: 1.014 }], at: at(3, '07:00') }]);
  return out;
}
