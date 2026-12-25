/** Text a tile must hold on one line at the phone's normal text size: its longest word. */
const TEXT_W = 90;
/** What a tile takes besides its text: padding at both sides. */
const PAD_W = 20;
/** An icon beside the text, with its gap. */
const ICON_W = 28;
export const TILE_GAP = 8;

/**
 * How a grid of tiles is laid out in a width: as many columns as still hold a tile's longest word at the
 * phone's text size, so nothing is cut or broken mid-word. The icon sits beside the text while that
 * leaves two columns, above it where the phone is too narrow (or its text too large), and one column is
 * the last resort. On a phone that is two columns; a third would cut "measurements" on most.
 */
export function tileLayout(width: number, fontScale: number): { columns: number; stacked: boolean } {
  const text = TEXT_W * Math.max(1, fontScale) + PAD_W;
  const fit = (tile: number) => Math.floor((width + TILE_GAP) / (tile + TILE_GAP));
  const beside = fit(text + ICON_W);
  if (beside >= 2) return { columns: beside, stacked: false };
  return fit(text) >= 2 ? { columns: 2, stacked: true } : { columns: 1, stacked: false };
}
