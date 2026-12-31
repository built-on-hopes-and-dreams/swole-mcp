/** What one cell of a row has to hold, both as wide as they want to be: its label, which keeps its size, and its value. */
export interface CellNeed {
  label: number;
  value: number;
}

/** Below this share of their size, four figures side by side read worse than two rows of two. */
const SMALLEST = 0.75;
/** Text is laid out in whole pixels: what a value may come out wider than measured, dp. */
const SLACK = 2;

/**
 * How a row holds its values, all at one size: each cell gets an equal share, or the room it needs when that is more.
 * Only a row too narrow for them all makes the values smaller, every one by the same factor, and one that would make
 * them too small goes two to a row. Labels are never cut or shrunk. `equal`: every column is as wide as the next, in every row.
 */
export function fitRow(cells: readonly CellNeed[], width: number, gap: number, columns = cells.length, equal = false): { columns: number; scale: number; needs: number[] } {
  const rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, i) => cells.slice(i * columns, (i + 1) * columns));
  const needs = (row: readonly CellNeed[], scale: number) => row.map((c) => Math.max(c.label, (c.value + SLACK) * scale));
  const fits = (scale: number) => rows.every((row) => (equal ? Math.max(0, ...needs(row, scale)) * columns + gap * (columns - 1) : needs(row, scale).reduce((a, n) => a + n, gap * (row.length - 1))) <= width);
  // Labels keep their size, so a row that can't hold even those takes fewer to a row.
  if (columns > 1 && !fits(0)) return fitRow(cells, width, gap, columns > 2 ? 2 : 1, equal);
  let scale = 1;
  while (scale > SMALLEST && !fits(scale)) scale -= 0.02;
  if (!fits(scale) && columns > 2) return fitRow(cells, width, gap, 2, equal);
  while (scale > 0.4 && !fits(scale)) scale -= 0.02;
  return { columns, scale, needs: rows.flatMap((row) => needs(row, scale)) };
}
