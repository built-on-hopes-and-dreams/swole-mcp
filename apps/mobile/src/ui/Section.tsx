import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { FormGroup } from './FormGroup';
import { InfoButton } from './InfoButton';
import { Body } from './Text';

/** A part's name, with what it means behind an ⓘ. */
export function Heading({ title, about, end }: { title: string; about?: string; /** At its end: a total, a menu. */ end?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.xs, paddingHorizontal: t.space.md }}>
      <Body accessibilityRole="header" weight="500" tone="muted" style={{ flexShrink: 1, fontSize: t.type.body, lineHeight: 22 }}>{title}</Body>
      {about ? <InfoButton title={title} about={[{ text: about }]} /> : null}
      {end ? <View style={{ flexGrow: 1, flexShrink: 1, alignItems: 'flex-end' }}>{end}</View> : null}
    </View>
  );
}

/** One part of a settings screen: its name, what it means behind an ⓘ, and its controls in one group. Each is a row (ui/FormGroup). */
export function Section({ title, about, end, children }: { title: string; about?: string; end?: ReactNode; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      <Heading title={title} about={about} end={end} />
      <FormGroup>{children}</FormGroup>
    </View>
  );
}
