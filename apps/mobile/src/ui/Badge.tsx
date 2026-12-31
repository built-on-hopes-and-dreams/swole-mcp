import { View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';

export const BADGE = 40;

/** An icon on a soft disc in the accent: what kind of thing a row is. */
export function Badge({ glyph, tone = 'accent' }: { glyph: GlyphSlot; tone?: 'accent' | 'danger' }) {
  const t = useTheme();
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: BADGE, height: BADGE, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: tone === 'danger' ? t.colors.raised : t.colors.accentSoft }}>
      <Glyph name={glyph} size={22} color={t.colors[tone]} />
    </View>
  );
}
