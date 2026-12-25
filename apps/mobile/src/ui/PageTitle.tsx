import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body } from './Text';

/** What a page with no floating header opens with (Home's greeting): a quiet line, a large name on one line however long it is, and the page's action beside them. It scrolls away with the page. */
export function PageTitle({ kicker, title, action }: { kicker?: string; title: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, marginBottom: t.space.lg }}>
      <View accessible accessibilityRole="header" style={{ flex: 1 }}>
        {kicker ? <Body tone="muted">{kicker}</Body> : null}
        <Body weight="700" numberOfLines={1} style={{ fontSize: t.type.page, lineHeight: Math.round(t.type.page * t.type.boldLeading) }}>
          {title}
        </Body>
      </View>
      {action}
    </View>
  );
}
