import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Display, Kicker } from './Text';

/**
 * Top of a tab page. The page's own title sits in the first row, where the app's brand used to be,
 * with the page's action on the right, so the content starts higher (ADR 0040).
 */
export function TabHeader({
  title,
  kicker,
  sub,
  right,
  lines = 1,
}: {
  title: string;
  kicker?: string;
  sub?: string;
  right?: ReactNode;
  /** Lines the title may take; one line shrinks a long title to fit. */
  lines?: number;
}) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: t.space.lg, gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <View style={{ flex: 1 }}>
          {kicker ? <Kicker>{kicker}</Kicker> : null}
          <Display size={t.type.page} numberOfLines={lines} adjustsFontSizeToFit={lines === 1} minimumFontScale={0.7}>
            {title}
          </Display>
        </View>
        {right}
      </View>
      {sub ? <Body tone="muted">{sub}</Body> : null}
    </View>
  );
}
