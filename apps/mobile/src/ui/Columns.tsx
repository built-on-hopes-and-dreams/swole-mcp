import { Children, type ReactNode } from 'react';
import { View } from 'react-native';

/**
 * A grid of `of` equal columns, a row after another. Every row is a row of its own that shares its width out, so what stands in it can't
 * drop to the next: widths written as shares of a wrapping row add up to a hair more than the row at some screen zooms (seven of a
 * week's days did, and dates stood under the wrong weekday). A last row that isn't full keeps the columns' width.
 */
export function Columns({ of, gap = 0, rowGap = gap, label, children }: { of: number; gap?: number; rowGap?: number; label?: string; children: ReactNode }) {
  const cells = Children.toArray(children);
  return (
    <View style={{ rowGap }} accessibilityLabel={label}>
      {Array.from({ length: Math.ceil(cells.length / of) }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row', columnGap: gap }}>
          {Array.from({ length: of }, (_, i) => (
            <View key={i} style={{ flex: 1, minWidth: 0 }}>{cells[row * of + i] ?? null}</View>
          ))}
        </View>
      ))}
    </View>
  );
}
