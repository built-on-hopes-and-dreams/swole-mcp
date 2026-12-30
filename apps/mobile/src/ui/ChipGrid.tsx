import type { ComponentProps } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { CHIP_PAD, Chip } from './Chip';
import { rowsOf } from './chipRows';

type GridChip = Omit<ComponentProps<typeof Chip>, 'tall'> & { key: string };

/**
 * A few actions of a sheet as one block, tall enough for a thumb in the middle of a set: each row runs from edge to
 * edge, so it lines up with the wheels over it and the button under it. A chip has its words' width and grows by its part of what is
 * left. When the phone or its text leaves no room for one row, there are two of about as many (chipRows).
 */
export function ChipGrid({ chips }: { chips: readonly GridChip[] }) {
  const t = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const rows = rowsOf(chips, { width: width - 2 * t.space.lg, gap: t.space.sm, pad: 2 * CHIP_PAD, fontScale });
  return (
    <View style={{ gap: t.space.sm }}>
      {rows.map((row) => (
        <View key={row[0]!.key} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {row.map(({ key, ...chip }) => (
            <View key={key} style={{ flexGrow: 1 }}>
              <Chip {...chip} tall />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
