/**
 * The US Navy circumference estimate of body fat (lifestyle B-3, 2.7): Hodgdon J.A. and Beckett M.B.
 * (1984), "Prediction of percent body fat for U.S. Navy men/women from body circumferences and
 * height", Naval Health Research Center reports 84-11 and 84-29, in the log10 form of DoD
 * Instruction 1308.3 (circumferences and height in inches). Male basis: neck and waist at the navel;
 * female basis: neck, waist at its narrowest and hips. Labelled an estimate; saved only when the user
 * taps "save estimate" (method `navy`).
 */
export type CalcBasis = 'female' | 'male';

const IN = 0.0254;

export interface NavyInput {
  basis: CalcBasis;
  heightM: number;
  neckM: number;
  /** Male basis: waist at the navel. Female basis: waist at its narrowest. */
  waistM: number;
  /** Female basis only. */
  hipsM?: number;
}

/** Body-fat fraction (0–1), or null when the tape values can't give one (waist not above neck, missing hips). */
export function navyBodyFat(x: NavyInput): number | null {
  const h = x.heightM / IN;
  const neck = x.neckM / IN;
  const waist = x.waistM / IN;
  let pct: number;
  if (x.basis === 'male') {
    if (waist <= neck) return null;
    pct = 86.01 * Math.log10(waist - neck) - 70.041 * Math.log10(h) + 36.76;
  } else {
    if (x.hipsM == null) return null;
    const hips = x.hipsM / IN;
    if (waist + hips <= neck) return null;
    pct = 163.205 * Math.log10(waist + hips - neck) - 97.684 * Math.log10(h) - 78.387;
  }
  const f = pct / 100;
  return Number.isFinite(f) && f > 0 ? f : null;
}

/** Which tape sites the estimate needs for a basis (the form asks for these). */
export const navySites = (basis: CalcBasis) => (basis === 'male' ? (['neck', 'waist_navel'] as const) : (['neck', 'waist_narrowest', 'hips'] as const));
