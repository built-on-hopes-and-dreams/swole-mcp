import type { Theme } from '../theme/ThemeProvider';

/** The size of the words along a chart's edges, as ui/Text's Label draws them, and how wide one figure of them is. */
const LABEL = 13;
const FIGURE = 0.6;

/** How wide the column of values beside a chart has to be for its longest one, at the phone's text size, up to a third of the chart. */
export function axisWidth(t: Theme, texts: readonly string[], width: number, fontScale: number): number {
  const longest = Math.max(0, ...texts.map((s) => s.length));
  return Math.min(Math.ceil(longest * LABEL * FIGURE * fontScale) + t.space.sm, Math.floor(width / 3));
}
