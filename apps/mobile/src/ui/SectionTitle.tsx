import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { InfoButton } from './InfoButton';
import { Body, Label } from './Text';

/**
 * The name of a part of a page that shows things (a chart, cards, a shelf), over it: what it is, a line about
 * the user's own in it (a count), what it means behind an ⓘ, and its action at the end. A group of settings has
 * the quieter heading of ui/Section.
 */
export function SectionTitle({ title, detail, about, action }: { title: string; detail?: string; about?: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
          <Body accessibilityRole="header" weight="700" style={{ flexShrink: 1, fontSize: t.type.section, lineHeight: Math.round(t.type.section * t.type.boldLeading) }}>
            {title}
          </Body>
          {about ? <InfoButton title={title} about={[{ text: about }]} /> : null}
        </View>
        {detail ? <Label>{detail}</Label> : null}
      </View>
      {action}
    </View>
  );
}
