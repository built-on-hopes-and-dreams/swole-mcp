import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { InfoButton } from './InfoButton';

/** The name of a thing (`children`), and what it means behind an ⓘ beside it. */
export function AboutName({ name, about, style, children }: { name: string; about?: string; style?: ViewStyle; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }, style]}>
      {children}
      {about ? <InfoButton title={name} about={[{ text: about }]} /> : null}
    </View>
  );
}
