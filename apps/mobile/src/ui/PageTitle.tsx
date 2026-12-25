import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body } from './Text';

/** The name of a page that has no floating header (Home), large, on the page itself, with the page's action beside it. It scrolls away with the page. */
export function PageTitle({ title, action }: { title: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, marginBottom: t.space.lg }}>
      <Body accessibilityRole="header" weight="700" style={{ flex: 1, fontSize: t.type.page, lineHeight: Math.round(t.type.page * t.type.boldLeading) }}>
        {title}
      </Body>
      {action}
    </View>
  );
}
