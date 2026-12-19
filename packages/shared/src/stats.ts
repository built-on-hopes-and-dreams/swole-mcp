/**
 * Small, exact statistics the lifestyle figures need (lifestyle 2.6, 2.8): means, sample SD, an
 * ordinary least-squares line with its slope's standard error, Student's t quantiles for honest
 * intervals on few points, and circular statistics for clock times (23:30 and 00:30 are an hour
 * apart, not 23). Pure; no dependencies.
 */

export const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Sample standard deviation (n − 1). NaN for fewer than two values. */
export function sd(xs: readonly number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface LineFit {
  slope: number;
  intercept: number;
  /** Standard error of the slope (NaN with fewer than three points). */
  slopeSe: number;
  n: number;
}

/** Ordinary least squares y = intercept + slope·x. */
export function fitLine(points: readonly { x: number; y: number }[]): LineFit {
  const n = points.length;
  const mx = mean(points.map((p) => p.x));
  const my = mean(points.map((p) => p.y));
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (const p of points) sse += (p.y - intercept - slope * p.x) ** 2;
  const slopeSe = n > 2 ? Math.sqrt(sse / (n - 2) / sxx) : NaN;
  return { slope, intercept, slopeSe, n };
}

// ── Student's t ──────────────────────────────────────────────────────────────

function logGamma(x: number): number {
  // Lanczos approximation (g = 7, n = 9), accurate to ~1e-15 for x > 0.
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  x -= 1;
  let a = c[0]!;
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized incomplete beta I_x(a, b), continued fraction (Numerical Recipes, betacf). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (x: number, a: number, b: number) => {
    const tiny = 1e-300;
    let c = 1;
    let d = 1 - ((a + b) * x) / (a + 1);
    d = 1 / (Math.abs(d) < tiny ? tiny : d);
    let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
      d = 1 + aa * d;
      c = 1 + aa / c;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = Math.abs(c) < tiny ? tiny : c;
      h *= d * c;
      aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
      d = 1 + aa * d;
      c = 1 + aa / c;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = Math.abs(c) < tiny ? tiny : c;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (front * cf(x, a, b)) / a : 1 - (front * cf(1 - x, b, a)) / b;
}

/** P(T ≤ t) for Student's t with `df` degrees of freedom. */
export function studentTCdf(t: number, df: number): number {
  const p = 0.5 * incompleteBeta(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - p : p;
}

/** The t value with P(T ≤ t) = p (bisection; |t| < 1000). */
export function studentTQuantile(p: number, df: number): number {
  let lo = -1000;
  let hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (studentTCdf(mid, df) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Half-width multiplier of a two-sided interval with this coverage (0.8 → t at 0.9). */
export const tMultiplier = (coverage: number, df: number) => studentTQuantile(0.5 + coverage / 2, df);

// ── circular (clock times) ───────────────────────────────────────────────────

const MIN_PER_DAY = 1440;

/** Mean clock time in minutes after midnight (0–1440) of times given in minutes after midnight. */
export function circularMeanMin(mins: readonly number[]): number {
  let s = 0;
  let c = 0;
  for (const m of mins) {
    const a = (2 * Math.PI * m) / MIN_PER_DAY;
    s += Math.sin(a);
    c += Math.cos(a);
  }
  const a = Math.atan2(s / mins.length, c / mins.length);
  return (((a * MIN_PER_DAY) / (2 * Math.PI)) % MIN_PER_DAY + MIN_PER_DAY) % MIN_PER_DAY;
}

/** Circular standard deviation in minutes: sqrt(−2 ln R) scaled to the day (Mardia 1972). */
export function circularSdMin(mins: readonly number[]): number {
  let s = 0;
  let c = 0;
  for (const m of mins) {
    const a = (2 * Math.PI * m) / MIN_PER_DAY;
    s += Math.sin(a);
    c += Math.cos(a);
  }
  const r = Math.hypot(s, c) / mins.length;
  return (Math.sqrt(-2 * Math.log(Math.max(r, 1e-12))) * MIN_PER_DAY) / (2 * Math.PI);
}

/** Signed difference a − b on the clock, in (−720, 720] minutes. */
export function clockDiffMin(a: number, b: number): number {
  let d = (a - b) % MIN_PER_DAY;
  if (d > MIN_PER_DAY / 2) d -= MIN_PER_DAY;
  if (d <= -MIN_PER_DAY / 2) d += MIN_PER_DAY;
  return d;
}

/** A seeded PRNG (mulberry32) and a normal draw, for simulation tests and acceptance scripts. */
export function rng(seed: number): { next(): number; normal(mu?: number, sigma?: number): number } {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    normal(mu = 0, sigma = 1) {
      const u = Math.max(next(), 1e-12);
      const v = next();
      return mu + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}
