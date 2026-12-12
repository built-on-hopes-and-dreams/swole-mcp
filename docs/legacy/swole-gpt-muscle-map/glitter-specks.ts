const SPECK_COUNT = 36;

export type GlitterSpeck = {
  x: number;
  phase: number;
  sway: number;
  size: number;
  hot: boolean;
};

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tighter at the head, wider at the shoulders and hips — a body-shaped column. */
function bodyWidthAt(along: number): number {
  const head = Math.exp(-((along - 0.12) ** 2) / 0.012) * 0.07;
  const shoulders = Math.exp(-((along - 0.32) ** 2) / 0.02) * 0.16;
  const waist = Math.exp(-((along - 0.52) ** 2) / 0.018) * 0.09;
  const hips = Math.exp(-((along - 0.7) ** 2) / 0.022) * 0.14;
  return 0.05 + head + shoulders + waist + hips;
}

export function createGlitterSpecks(count = SPECK_COUNT): GlitterSpeck[] {
  const rand = mulberry32(0xa11ce);
  const specks: GlitterSpeck[] = [];
  for (let index = 0; index < count; index += 1) {
    const along = rand();
    const spread = bodyWidthAt(along);
    specks.push({
      x: 0.5 + (rand() - 0.5) * 2 * spread,
      phase: rand(),
      sway: (rand() - 0.5) * 0.04,
      size: 1.1 + rand() * 2.2,
      hot: rand() > 0.55,
    });
  }
  return specks;
}
