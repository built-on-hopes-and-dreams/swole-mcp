/** What a tall chip's text takes for each letter, dp: a little more than a figure, which is what they mostly say. */
const LETTER_W = 8.5;

/** Chips in as few rows as hold their words at the phone's text size, each row with about as many: five go three and two, never four and one. */
export function rowsOf<T extends { label: string }>(chips: readonly T[], room: { width: number; gap: number; pad: number; fontScale: number }): T[][] {
  const need = (row: readonly T[]) => row.reduce((sum, c) => sum + c.label.length * LETTER_W * Math.max(1, room.fontScale) + room.pad, room.gap * (row.length - 1));
  for (let n = 1; ; n++) {
    const rows: T[][] = [];
    for (let i = 0, left = n; i < chips.length; left--) {
      const many = Math.ceil((chips.length - i) / left);
      rows.push(chips.slice(i, (i += many)));
    }
    if (n >= chips.length || rows.every((r) => need(r) <= room.width)) return rows;
  }
}
