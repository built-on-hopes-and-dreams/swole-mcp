import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { InfoButton } from './InfoButton';
import { Kicker } from './Text';

/** A part's name, with what it means behind an ⓘ. */
export function Heading({ title, about }: { title: string; about?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      <Kicker style={{ flexShrink: 1 }}>{title}</Kicker>
      {about ? <InfoButton title={title} about={[{ text: about }]} /> : null}
    </View>
  );
}

/** One part of a settings screen: its name, what it means behind an ⓘ, and its controls. */
export function Section({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      <Heading title={title} about={about} />
      {children}
    </View>
  );
}
