// A damped spring sampled as an Android pathInterpolator path (time 0..1 → progress, may pass 1).
// Shared by the config plugin (writes res/interpolator) and its test.

/**
 * Progress of an underdamped spring released from 0 toward 1, over normalised time 0..1.
 * `dampingRatio` < 1 overshoots; `settle` is how far the envelope has decayed by t = 1.
 */
function springAt(t, { dampingRatio, settle }) {
  const zeta = dampingRatio;
  const omega = -Math.log(settle) / zeta; // envelope e^(-ζωt) reaches `settle` at t = 1
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
}

/** pathData for <pathInterpolator>: starts at 0,0, ends exactly at 1,1, x strictly increasing. */
function springPath({ dampingRatio = 0.8, settle = 0.002, points = 48 } = {}) {
  const end = springAt(1, { dampingRatio, settle });
  const fmt = (n) => Number(n.toFixed(4)).toString();
  const parts = ['M0,0'];
  for (let i = 1; i < points; i++) {
    const t = i / points;
    parts.push(`L${fmt(t)},${fmt(springAt(t, { dampingRatio, settle }) / end)}`);
  }
  parts.push('L1,1');
  return parts.join(' ');
}

module.exports = { springAt, springPath };
