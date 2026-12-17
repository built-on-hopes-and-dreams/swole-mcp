import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Display, Label } from './Text';

/** Brand mark and wordmark + a right-hand slot (action). Top of sign-in, onboarding and the profile gate; the app's own pages start with their title instead (ADR 0040). */
export function Masthead({ right }: { right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: 28 }}>
      <Glyph name="brand.mark" size={24} color={t.colors.accent} />
      <Display size={22}>Swole</Display>
      <View style={{ flex: 1 }} />
      {typeof right === 'string' ? <Label>{right}</Label> : right}
    </View>
  );
}
