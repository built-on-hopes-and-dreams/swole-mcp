/**
 * A label photo's lines back into the label's rows (D-4). Text recognition returns a nutrition
 * table's cells as separate lines, often column by column ("Energy", "Protein" … then "450 kcal",
 * "12 g" …). The shared parser reads rows ("Energy 450 kcal 225 kcal"), so lines whose vertical
 * centres lie within half a line's height of each other are one row, read left to right. Pure.
 */
export interface Box {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function labelRows(lines: readonly Box[]): string {
  const sorted = [...lines].filter((l) => l.text.trim()).sort((a, b) => a.top + a.bottom - (b.top + b.bottom));
  const rows: { centre: number; height: number; items: Box[] }[] = [];
  for (const l of sorted) {
    const centre = (l.top + l.bottom) / 2;
    const height = Math.max(1, l.bottom - l.top);
    const row = rows[rows.length - 1];
    if (row && Math.abs(centre - row.centre) <= Math.min(height, row.height) / 2) {
      row.items.push(l);
      row.centre = row.items.reduce((a, x) => a + (x.top + x.bottom) / 2, 0) / row.items.length;
      row.height = Math.min(row.height, height);
    } else rows.push({ centre, height, items: [l] });
  }
  return rows.map((r) => r.items.sort((a, b) => a.left - b.left).map((x) => x.text.trim()).join('  ')).join('\n');
}
