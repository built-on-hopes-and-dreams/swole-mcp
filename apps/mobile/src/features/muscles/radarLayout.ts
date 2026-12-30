/** Where everything of the muscle web stands (ADR 0067): pure, so a test can measure it. */
export interface Box {
  width: number;
  height: number;
}
export interface RadarLayout {
  r: number;
  cx: number;
  cy: number;
  height: number;
  /** The top left of each corner's words. */
  labels: readonly { x: number; y: number }[];
}

/** The way out of the middle to corner `i` of `n`, the first at the top. */
export const cornerAt = (i: number, n: number): readonly [number, number] => {
  const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)];
};

/** The words follow the phone's text size this far, and on a narrow page less: past it nine of them leave no web between them. */
export const textMax = (width: number) => Math.min(1.3, Math.max(1, (width / 2 - 47) / 70));

const MAX_R = 120;
const MIN_R = 40;

/**
 * The biggest web whose words fit the width, and each corner's words exactly `gap` from their corner: straight above or
 * below it, or beside it at a height both sides share, so left and right mirror each other however long the words are.
 * Where big text would run into its neighbours down a side, their words spread out up and down, still `gap` from their corners.
 */
export function radarLayout(boxes: readonly Box[], width: number, gap: number): RadarLayout {
  const n = boxes.length;
  const reach = boxes.map((b) => gap + b.height / 2);
  const first = boxes.map((_, i) => cornerAt(i, n)[1] * reach[i]!);
  let l = placed(boxes, width, gap, first);
  // Words that moved change the web's size, and that where they have to stand: it settles within a few rounds.
  for (let i = 0; i < 6 && !clear(l.labels, boxes); i++) l = placed(boxes, width, gap, spread(boxes, l.r, first, reach));
  return l;
}

/** Less than any screen shows: words that just touch are clear of each other. */
const NONE = 0.01;
const clear = (at: RadarLayout['labels'], boxes: readonly Box[]) =>
  at.every((p, i) => at.every((q, j) => j <= i || p.x + boxes[i]!.width <= q.x + NONE || q.x + boxes[j]!.width <= p.x + NONE || p.y + boxes[i]!.height <= q.y + NONE || q.y + boxes[j]!.height <= p.y + NONE));

/** Down the right side (the left is its mirror), each word's height off its corner so that none stands on the next: moved down from the top, then up from the bottom, as little as it takes. */
function spread(boxes: readonly Box[], r: number, first: readonly number[], reach: readonly number[]): number[] {
  const n = boxes.length;
  const out = [...first];
  const side = Array.from({ length: Math.ceil(n / 2) - 1 }, (_, k) => k + 1);
  const corner = (i: number) => cornerAt(i, n)[1] * r;
  const tall = (i: number, j: number) => (boxes[i]!.height + boxes[j]!.height) / 2;
  side.forEach((i, k) => {
    const above = side[k - 1];
    if (above !== undefined) out[i] = Math.min(reach[i]!, Math.max(out[i]!, corner(above) + out[above]! + tall(above, i) - corner(i)));
    else out[i] = -reach[i]!;
  });
  out[side.at(-1)!] = reach[side.at(-1)!]!;
  for (const i of [...side].reverse().slice(1)) out[i] = Math.max(-reach[i]!, Math.min(out[i]!, corner(i + 1) + out[i + 1]! - tall(i, i + 1) - corner(i)));
  for (const i of side) out[n - i] = out[i]!;
  return out;
}

/** `heights`: how far the middle of each corner's words is under its corner. */
function placed(boxes: readonly Box[], width: number, gap: number, heights: readonly number[]): RadarLayout {
  const n = boxes.length;
  // From its corner to the middle of its words.
  const offs = boxes.map((b, i): readonly [number, number] => {
    const [dx] = cornerAt(i, n);
    const half = b.height / 2;
    const y = heights[i]!;
    if (Math.abs(dx) < 1e-6) return [0, y];
    const over = Math.max(0, Math.abs(y) - half);
    return [Math.sign(dx) * (b.width / 2 + Math.sqrt(Math.max(0, gap * gap - over * over))), y];
  });
  const fits = boxes.map((b, i) => {
    const [dx] = cornerAt(i, n);
    return Math.abs(dx) < 1e-6 ? MAX_R : (width / 2 - Math.abs(offs[i]![0]) - b.width / 2) / Math.abs(dx);
  });
  const r = Math.max(MIN_R, Math.min(MAX_R, ...fits));
  const tops = boxes.map((b, i) => cornerAt(i, n)[1] * r + offs[i]![1] - b.height / 2);
  const top = Math.min(-r, ...tops);
  const bottom = Math.max(...tops.map((y, i) => y + boxes[i]!.height), ...boxes.map((_, i) => cornerAt(i, n)[1] * r));
  const cx = width / 2;
  const cy = -top;
  return { r, cx, cy, height: bottom - top, labels: boxes.map((b, i) => ({ x: cx + cornerAt(i, n)[0] * r + offs[i]![0] - b.width / 2, y: cy + tops[i]! })) };
}
