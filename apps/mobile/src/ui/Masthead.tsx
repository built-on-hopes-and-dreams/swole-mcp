import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** Brand mark + hairline + a right-hand slot (section marker, action). Top of every screen. */
export function Masthead({ right, left }: { right?: ReactNode; left?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: 28 }}>
      {left ?? (
        <>
          <Glyph name="brand.mark" size={22} color={t.colors.accent} />
          <Label tone="ink">Swole</Label>
        </>
      )}
      <View style={{ flex: 1, height: 1, backgroundColor: t.colors.line, marginHorizontal: t.space.sm }} />
      {typeof right === 'string' ? <Label>{right}</Label> : right}
    </View>
  );
}
