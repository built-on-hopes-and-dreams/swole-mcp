/**
 * Targets, the setup calculator and the health guardrail (lifestyle D-6, X-6, 2.6). Swole proposes
 * and shows its formulas; the user (or their agent, as a proposal) decides. Every number comes from
 * TARGETS in lifestyle-constants.ts. Energy in joules.
 *
 * - Resting energy: Mifflin M.D., St Jeor S.T. et al. (1990), "A new predictive equation for resting
 *   energy expenditure in healthy individuals", Am J Clin Nutr 51(2):241-7:
 *   10·kg + 6.25·cm − 5·years + 5 (male basis) or − 161 (female basis), kcal/day.
 *   With a recent body-fat reading, Katch–McArdle (McArdle, Katch & Katch, Exercise Physiology):
 *   370 + 21.6·lean kg, kcal/day.
 * - Starting expenditure: resting × the activity factor the user picks (training is inside it).
 * - Phase energy change: rate (kg/week) × ENERGY.perKgJ ÷ 7 per day.
 * - Protein g/kg, fat share of energy, carbohydrate the remainder, fibre per 1,000 kcal.
 * - The guardrail (X-6) mirrors app.check_nutrition_plan: a plan whose training or rest energy is
 *   under the floor, or whose loss is faster than the line, is active only once confirmed that far.
 */
import { ENERGY, KCAL, TARGETS } from '../lifestyle-constants.ts';
import type { CalcBasis } from '../body/navy.ts';

export type Phase = 'cut' | 'maintain' | 'gain';
export const DAY_KINDS = ['training', 'rest', 'fasting'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

export interface DayTargets {
  energyJ: number;
  proteinG: number;
  fatG: number;
  carbohydrateG: number;
  fibreG: number;
  /** m³, or null when no water target. */
  waterM3: number | null;
}

export type PlanTargets = Record<DayKind, DayTargets>;

export interface CalcInput {
  basis: CalcBasis;
  massKg: number;
  heightM: number;
  ageYears: number;
  activityFactor: (typeof TARGETS.activityFactors)[number];
  /** A body-fat fraction read within BODY.katchMcArdleMaxAgeDays, if any: Katch–McArdle is offered. */
  recentBodyFat?: number | null;
}

/** Mifflin–St Jeor resting energy, J/day. */
export function mifflinStJeorJ(x: Pick<CalcInput, 'basis' | 'massKg' | 'heightM' | 'ageYears'>): number {
  const kcal = 10 * x.massKg + 6.25 * (x.heightM * 100) - 5 * x.ageYears + (x.basis === 'male' ? 5 : -161);
  return kcal * KCAL;
}

/** Katch–McArdle resting energy from lean mass, J/day. */
export const katchMcArdleJ = (massKg: number, bodyFat: number): number => (370 + 21.6 * massKg * (1 - bodyFat)) * KCAL;

export type RestingMethod = 'mifflin_st_jeor' | 'katch_mcardle';

export function restingEnergyJ(x: CalcInput, method: RestingMethod = 'mifflin_st_jeor'): number {
  if (method === 'katch_mcardle') {
    if (x.recentBodyFat == null) throw new Error('Katch–McArdle needs a recent body-fat reading');
    return katchMcArdleJ(x.massKg, x.recentBodyFat);
  }
  return mifflinStJeorJ(x);
}

/** Daily energy change for a weekly rate (kg/week; negative = loss). */
export const dailyEnergyChangeJ = (rateKgPerWeek: number): number => (rateKgPerWeek * ENERGY.perKgJ) / 7;

/** The proposed weekly rate for a phase (kg/week). */
export function proposedRate(phase: Phase, massKg: number): number {
  if (phase === 'cut') return -TARGETS.cutRateShare * massKg;
  if (phase === 'gain') return TARGETS.gainRateShare * massKg;
  return 0;
}

/** Macros for an energy target (D-6): protein g/kg first, fat a share of energy, carbohydrate the rest. */
export function macrosFor(energyJ: number, massKg: number, phase: Phase, o: { proteinPerKg?: number; fatShare?: number } = {}): Omit<DayTargets, 'waterM3'> {
  const kcal = energyJ / KCAL;
  const proteinG = (o.proteinPerKg ?? (phase === 'cut' ? TARGETS.proteinPerKgCut : TARGETS.proteinPerKg)) * massKg;
  const fatShare = Math.max(o.fatShare ?? TARGETS.fatShare, TARGETS.fatShareFloor);
  const fatG = (kcal * fatShare) / TARGETS.atwater.fat;
  const carbohydrateG = Math.max(0, (kcal - proteinG * TARGETS.atwater.protein - fatG * TARGETS.atwater.fat) / TARGETS.atwater.carbohydrate);
  return { energyJ, proteinG, fatG, carbohydrateG, fibreG: kcal * TARGETS.fibrePerKcal };
}

export interface Proposal {
  restingJ: number;
  restingMethod: RestingMethod;
  expenditureJ: number;
  phase: Phase;
  rateKgPerWeek: number;
  targets: PlanTargets;
  /** Each formula in words with its numbers, for the info sheet. */
  workings: string[];
}

export class TargetRuleError extends Error {
  readonly reason: 'minor_cut' | 'minor_deficit' | 'protein_range' | 'activity';
  constructor(reason: TargetRuleError['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}

/**
 * The setup calculator (O-12): proposes training, rest and fasting targets. Training and rest start
 * equal (the user may split them); fasting days start from the rest-day numbers (2.6). Under 18 no
 * cut and no deficit (X-6, O-14).
 */
export function proposePlan(x: CalcInput & { phase: Phase; rateKgPerWeek?: number; method?: RestingMethod; proteinPerKg?: number; waterM3?: number | null }): Proposal {
  if (!TARGETS.activityFactors.includes(x.activityFactor)) throw new TargetRuleError('activity', `Activity factor must be one of ${TARGETS.activityFactors.join(', ')}`);
  const minor = x.ageYears < TARGETS.adultAge;
  if (minor && x.phase === 'cut') throw new TargetRuleError('minor_cut', 'No cut phase under 18');
  const rate = x.rateKgPerWeek ?? proposedRate(x.phase, x.massKg);
  if (minor && rate < 0) throw new TargetRuleError('minor_deficit', 'No deficit under 18');
  const [pLo, pHi] = TARGETS.proteinRangePerKg;
  if (x.proteinPerKg != null && (x.proteinPerKg < pLo || x.proteinPerKg > pHi)) throw new TargetRuleError('protein_range', `Protein must be ${pLo}–${pHi} g/kg`);
  const method = x.method ?? 'mifflin_st_jeor';
  const restingJ = restingEnergyJ(x, method);
  const expenditureJ = restingJ * x.activityFactor;
  const energyJ = expenditureJ + dailyEnergyChangeJ(rate);
  const day: DayTargets = { ...macrosFor(energyJ, x.massKg, x.phase, { proteinPerKg: x.proteinPerKg }), waterM3: x.waterM3 ?? null };
  const kcal = (j: number) => Math.round(j / KCAL);
  return {
    restingJ,
    restingMethod: method,
    expenditureJ,
    phase: x.phase,
    rateKgPerWeek: rate,
    targets: { training: { ...day }, rest: { ...day }, fasting: { ...day } },
    workings: [
      method === 'katch_mcardle'
        ? `Resting energy (Katch–McArdle): 370 + 21.6 × lean mass = ${kcal(restingJ)} kcal`
        : `Resting energy (Mifflin–St Jeor, ${x.basis} basis): 10 × kg + 6.25 × cm − 5 × age ${x.basis === 'male' ? '+ 5' : '− 161'} = ${kcal(restingJ)} kcal`,
      `Expenditure: resting × activity ${x.activityFactor} = ${kcal(expenditureJ)} kcal`,
      `Phase ${x.phase}, ${rate.toFixed(2)} kg/week × 7,700 kcal/kg ÷ 7 = ${kcal(dailyEnergyChangeJ(rate))} kcal/day (an approximation)`,
      `Protein ${(day.proteinG / x.massKg).toFixed(1)} g/kg; fat ${Math.round(TARGETS.fatShare * 100)}% of energy; carbohydrate the rest; fibre 14 g per 1,000 kcal`,
    ],
  };
}

// ── the guardrail (X-6) ───────────────────────────────────────────────────────

export interface GuardLines {
  /** max(basis floor, resting energy), J/day. */
  energyFloorJ: number;
  /** Loss faster than this needs confirmation, kg/week (positive). */
  lossLineKgPerWeek: number;
}

export const guardLines = (basis: CalcBasis, restingJ: number, massKg: number): GuardLines => ({
  energyFloorJ: Math.max(TARGETS.energyFloorJ[basis], restingJ),
  lossLineKgPerWeek: TARGETS.lossLineShare * massKg,
});

export interface Confirmation {
  /** The lowest training/rest energy the user confirmed, J. */
  energyFloorJ: number;
  /** The fastest loss the user confirmed, kg/week (positive). */
  lossKgPerWeek: number;
}

export interface Judgement {
  /** Past a line at all. */
  pastLine: boolean;
  /** Past a line and further than any confirmation: saved as proposed until the user confirms in the app. */
  needsConfirmation: boolean;
  /** What a confirmation now records (the plan's own lowest energy and loss). */
  confirms: Confirmation;
  /** The lines the plan is past further than any confirmation: what the user is asked to confirm (X-6). */
  reasons: GuardReason[];
}

export type GuardReason = 'energy_floor' | 'loss_rate';
export const GUARD_REASONS = ['energy_floor', 'loss_rate'] as const satisfies readonly GuardReason[];

/** Fasting-day targets are not checked against the floor (owner's answer O7). */
export function judgePlan(plan: { rateKgPerWeek: number; targets: Pick<PlanTargets, 'training' | 'rest'> }, lines: GuardLines, confirmed: Confirmation | null): Judgement {
  const low = Math.min(plan.targets.training.energyJ, plan.targets.rest.energyJ);
  const loss = Math.max(0, -plan.rateKgPerWeek);
  const pastFloor = low < lines.energyFloorJ;
  const pastLoss = loss > lines.lossLineKgPerWeek;
  // A change within the confirmed range needs no new confirmation (2.6): only a line passed further than confirmed counts.
  const reasons: GuardReason[] = [];
  if (pastFloor && (!confirmed || low < confirmed.energyFloorJ)) reasons.push('energy_floor');
  if (pastLoss && (!confirmed || loss > confirmed.lossKgPerWeek)) reasons.push('loss_rate');
  return { pastLine: pastFloor || pastLoss, needsConfirmation: reasons.length > 0, confirms: { energyFloorJ: low, lossKgPerWeek: loss }, reasons };
}

/** The plan in force on a day: the active plan with the latest `effectiveFrom` at or before it. */
export function planOn<T extends { effectiveFrom: string; status: 'active' | 'proposed' }>(plans: readonly T[], day: string): T | null {
  let best: T | null = null;
  for (const p of plans) if (p.status === 'active' && p.effectiveFrom <= day && (!best || p.effectiveFrom > best.effectiveFrom)) best = p;
  return best;
}

