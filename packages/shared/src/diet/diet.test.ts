import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KCAL, TARGETS } from '../lifestyle-constants.ts';
import { rng } from '../stats.ts';
import { addDays } from '../calendar.ts';
import { dailyWeights } from '../body/trend.ts';
import { expenditure, type IntakeDay } from './expenditure.ts';
import { countsAsComplete, dayEndsAt, effectiveKind, isDayFixed, localDay } from './day.ts';
import { entryAmount, proteinByMeal, recipeValues, scaled, totals } from './totals.ts';
import { TargetRuleError, guardLines, judgePlan, macrosFor, mifflinStJeorJ, planOn, proposePlan, proposedRate } from './targets.ts';
import { fromSI, toSI } from '../units.ts';

const close = (a: number, b: number, eps: number) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b} (±${eps})`);

test('units: food mass, fluids and energy convert both ways (X-9)', () => {
  close(toSI('kcal', 1), 4184, 1e-9);
  close(fromSI('kj', 2_000_000), 2000, 1e-9);
  close(toSI('oz', 1), 28.349523125, 1e-12);
  close(fromSI('fl_oz', toSI('ml', 250)), 8.4535, 1e-3);
  close(fromSI('st_lb', toSI('kg', 63.5029318)), 140, 1e-6);
});

test('one nutrient shape: value × amount ÷ basis, missing stays missing, totals say how many are missing', () => {
  assert.equal(entryAmount({ quantity: 2, portionBasisAmount: 40 }), 80);
  assert.equal(entryAmount({ quantity: 150, portionBasisAmount: null }), 150);
  const roti = scaled({ energy_j: 1_000_000, protein_g: 10, vitamin_b12_ug: null }, { basisAmount: 100, basisUnit: 'g' }, 80);
  close(roti.energy_j!, 800_000, 1e-6);
  assert.equal(roti.vitamin_b12_ug, undefined);
  const b12 = scaled({ vitamin_b12_ug: 500 }, { basisAmount: 1, basisUnit: 'unit' }, 1);
  const t = totals([roti, b12]);
  close(t.protein_g.total, 8, 1e-9);
  assert.equal(t.protein_g.missing, 1);
  assert.equal(t.vitamin_b12_ug.total, 500);
  assert.equal(t.vitamin_b12_ug.missing, 1);
});

test('recipes: per 100 g of the cooked yield, per serving otherwise; a missing ingredient value is unknown', () => {
  const dal = { values: { energy_j: 1_400_000, protein_g: 24, iron_mg: 4 }, basisAmount: 100, basisUnit: 'g' as const, amount: 100 };
  const water = { values: { energy_j: 0, protein_g: 0 }, basisAmount: 100, basisUnit: 'g' as const, amount: 300 };
  const r = recipeValues([dal, water], { yieldG: 350 });
  close(r.values.protein_g!, (24 * 100) / 350, 1e-9);
  assert.equal(r.values.iron_mg, undefined);
  const s = recipeValues([dal], { servings: 2 });
  assert.deepEqual(s.basis, { basisAmount: 1, basisUnit: 'unit' });
  close(s.values.protein_g!, 12, 1e-9);
  const kept = recipeValues([{ ...dal, retention: { iron_mg: 0.9 } }], { yieldG: 100 });
  close(kept.values.iron_mg!, 3.6, 1e-9);
  // Weight lost in cooking is water: 200 g of a 90 % water vegetable cooked down to 160 g keeps 140 g water (87.5 %).
  const veg = { values: { energy_j: 100_000, water_g: 90 }, basisAmount: 100, basisUnit: 'g' as const, amount: 200 };
  const down = recipeValues([veg], { yieldG: 160 });
  close(down.values.water_g!, (140 * 100) / 160, 1e-9);
  close(down.values.energy_j!, (200_000 * 100) / 160, 1e-6);
});

test('Mifflin–St Jeor and the proposal show their working; macros add up', () => {
  // 80 kg, 1.80 m, 30 y, male basis: 10·80 + 6.25·180 − 5·30 + 5 = 1780 kcal.
  close(mifflinStJeorJ({ basis: 'male', massKg: 80, heightM: 1.8, ageYears: 30 }), 1780 * KCAL, 1e-6);
  close(mifflinStJeorJ({ basis: 'female', massKg: 60, heightM: 1.65, ageYears: 30 }), (600 + 1031.25 - 150 - 161) * KCAL, 1e-6);
  const p = proposePlan({ basis: 'male', massKg: 80, heightM: 1.8, ageYears: 30, activityFactor: 1.55, phase: 'cut' });
  close(p.rateKgPerWeek, -0.4, 1e-12);
  close(p.targets.training.energyJ, 1780 * 1.55 * KCAL - (0.4 * 7700 * KCAL) / 7, 1e-3);
  close(p.targets.training.proteinG, 160, 1e-9);
  const t = p.targets.rest;
  close((t.proteinG * 4 + t.fatG * 9 + t.carbohydrateG * 4) * KCAL, t.energyJ, 1);
  close(t.fibreG, (t.energyJ / KCAL) * 0.014, 1e-9);
  assert.deepEqual(p.targets.fasting, p.targets.rest);
  assert.equal(p.workings.length, 4);
  assert.equal(proposedRate('gain', 80), 0.2);
  // The fat floor holds even when a lower share is asked for.
  close(macrosFor(2000 * KCAL, 80, 'maintain', { fatShare: 0.1 }).fatG, (2000 * TARGETS.fatShareFloor) / 9, 1e-9);
});

test('under 18: no cut and no deficit; protein stays in range', () => {
  const base = { basis: 'female' as const, massKg: 55, heightM: 1.6, ageYears: 16, activityFactor: 1.55 as const };
  assert.throws(() => proposePlan({ ...base, phase: 'cut' }), (e) => e instanceof TargetRuleError && e.reason === 'minor_cut');
  assert.throws(() => proposePlan({ ...base, phase: 'maintain', rateKgPerWeek: -0.2 }), (e) => e instanceof TargetRuleError && e.reason === 'minor_deficit');
  assert.ok(proposePlan({ ...base, phase: 'gain' }).targets.rest.energyJ > 0);
  assert.throws(() => proposePlan({ ...base, ageYears: 30, phase: 'maintain', proteinPerKg: 3 }), (e) => e instanceof TargetRuleError && e.reason === 'protein_range');
});

test('guardrail: floor, loss line, confirmed once per plan and again only further past the line', () => {
  const lines = guardLines('female', 1300 * KCAL, 70);
  close(lines.energyFloorJ, 1300 * KCAL, 1e-6); // resting above the 1,200 floor
  close(lines.lossLineKgPerWeek, 0.7, 1e-12);
  const plan = (kcal: number, rate: number) => ({ rateKgPerWeek: rate, targets: { training: { energyJ: kcal * KCAL }, rest: { energyJ: kcal * KCAL } } }) as never;
  assert.equal(judgePlan(plan(1500, -0.5), lines, null).needsConfirmation, false);
  const past = judgePlan(plan(1250, -0.5), lines, null);
  assert.deepEqual(past.reasons, ['energy_floor']);
  assert.equal(past.needsConfirmation, true);
  const confirmed = past.confirms;
  assert.equal(judgePlan(plan(1260, -0.5), lines, confirmed).needsConfirmation, false, 'within the confirmed range');
  assert.equal(judgePlan(plan(1240, -0.5), lines, confirmed).needsConfirmation, true, 'further past the line');
  assert.deepEqual(judgePlan(plan(1500, -0.9), lines, confirmed).reasons, ['loss_rate']);
  assert.equal(judgePlan(plan(1500, -0.9), lines, confirmed).needsConfirmation, true);
  assert.deepEqual(judgePlan(plan(1260, -0.9), lines, confirmed).reasons, ['loss_rate'], 'energy within the confirmed range is not asked about again');
  close(guardLines('male', 1400 * KCAL, 80).energyFloorJ, 1500 * KCAL, 1e-6);
});

test('the plan on a day: latest active plan from at or before it', () => {
  const plans = [
    { id: 'a', effectiveFrom: '2026-11-01', status: 'active' as const },
    { id: 'b', effectiveFrom: '2026-12-01', status: 'active' as const },
    { id: 'c', effectiveFrom: '2026-11-15', status: 'proposed' as const },
  ];
  assert.equal(planOn(plans, '2026-11-20')!.id, 'a');
  assert.equal(planOn(plans, '2026-12-01')!.id, 'b');
  assert.equal(planOn(plans, '2026-10-01'), null);
});

test('day kind is known in the morning and fixed when the day ends at its offset (D-6)', () => {
  assert.equal(effectiveKind({ stored: null, routinePlansWorkout: true, workoutDone: false, workoutMakesTrainingDay: false }), 'training');
  assert.equal(effectiveKind({ stored: null, routinePlansWorkout: false, workoutDone: true, workoutMakesTrainingDay: false }), 'rest');
  assert.equal(effectiveKind({ stored: null, routinePlansWorkout: false, workoutDone: true, workoutMakesTrainingDay: true }), 'training');
  assert.equal(effectiveKind({ stored: 'fasting', routinePlansWorkout: true, workoutDone: true, workoutMakesTrainingDay: true }), 'fasting');
  // Monday in India (+05:30) ends at Monday 18:30 UTC.
  assert.equal(new Date(dayEndsAt('2026-12-14', 330)).toISOString(), '2026-12-14T18:30:00.000Z');
  assert.equal(isDayFixed('2026-12-14', 330, '2026-12-14T18:29:59.000Z'), false);
  assert.equal(isDayFixed('2026-12-14', 330, '2026-12-14T18:30:00.000Z'), true);
  assert.equal(localDay('2026-12-14T20:00:00Z', 330), '2026-12-15');
  assert.equal(countsAsComplete({ kind: 'fasting', complete: false }), true);
  assert.equal(countsAsComplete({ kind: 'rest', complete: false }), false);
  assert.equal(countsAsComplete(null), false);
});

/**
 * D-7 acceptance noise model: 8 weeks, true expenditure constant, daily intake varying around a
 * deficit or surplus, a steady 10–20 % under-report, daily weight noise SD 0.5 kg, 10+ weigh-in days
 * (here 5 of 7 days, morning), every day complete. From week 4 on, the estimate must land within
 * 150 kcal of (true expenditure − unlogged intake) in 80 % of runs.
 */
test('D-7 acceptance: expenditure on simulated 8-week datasets lands within 150 kcal of the log-relative truth', () => {
  const r = rng(7);
  const runs = 300;
  let hits = 0;
  let total = 0;
  for (let k = 0; k < runs; k++) {
    const trueE = (2300 + r.next() * 900) * KCAL;
    const under = 0.1 + r.next() * 0.1;
    const meanIntake = trueE + (r.next() * 1200 - 700) * KCAL;
    let w = 60 + r.next() * 40;
    const intake: IntakeDay[] = [];
    const weighIns: { day: string; at: string; massKg: number }[] = [];
    const eaten: number[] = [];
    for (let i = 0; i < 56; i++) {
      const day = addDays('2026-10-01', i);
      const ate = Math.max(800 * KCAL, meanIntake + r.normal(0, 350) * KCAL);
      eaten.push(ate);
      intake.push({ day, energyJ: ate * (1 - under), complete: true });
      if (i % 7 !== 3 && i % 7 !== 5) weighIns.push({ day, at: `${day}T07:00:00Z`, massKg: w + r.normal(0, 0.5) });
      w += (ate - trueE) / (7700 * KCAL);
    }
    const weights = dailyWeights(weighIns);
    for (let end = 27; end < 56; end += 7) {
      const res = expenditure(intake, weights, addDays('2026-10-01', end));
      assert.ok(res.ok);
      const window = eaten.slice(end - 27, end + 1);
      const truth = trueE - (window.reduce((a, b) => a + b, 0) / window.length) * under;
      total++;
      if (Math.abs(res.value.energyJ - truth) <= 150 * KCAL) hits++;
    }
  }
  assert.ok(hits / total >= 0.8, `within 150 kcal in ${((100 * hits) / total).toFixed(1)}% of estimates`);
});

test('expenditure needs 14 complete days and 10 weigh-in days in the window', () => {
  const intake = Array.from({ length: 28 }, (_, i) => ({ day: addDays('2026-11-01', i), energyJ: 2000 * KCAL, complete: i < 13 }));
  const weights = Array.from({ length: 28 }, (_, i) => ({ day: addDays('2026-11-01', i), massKg: 80 }));
  const res = expenditure(intake, weights, '2026-11-28');
  assert.deepEqual(res, { ok: false, completeDays: 13, weighInDays: 28, needs: { completeDays: 14, weighInDays: 10 } });
  intake[20]!.complete = true;
  const ok = expenditure(intake, weights, '2026-11-28');
  assert.ok(ok.ok);
  close(ok.value.energyJ, 2000 * KCAL, 1e-3);
});

test('protein per meal: missing protein is never zero, the total is "at least"', () => {
  const m = proteinByMeal([
    { mealSlotId: 'lunch', nutrients: { protein_g: 20 } },
    { mealSlotId: 'lunch', nutrients: { energy_j: 400_000 } },
    { mealSlotId: 'dinner', nutrients: { energy_j: 100_000 } },
  ]);
  assert.deepEqual(m.get('lunch'), { total: 20, missing: 1, of: 2 });
  assert.deepEqual(m.get('dinner'), { total: 0, missing: 1, of: 1 });
});
