import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { IconButton } from './IconButton';
import { Body, Display, Kicker } from './Text';

/**
 * Top of a pushed screen. Back and the accent kicker share the first row, where the app's brand
 * used to be, then an optional lead (e.g. avatar), the poster title and a sub-line (ADR 0040).
 */
export function PageHeader({ eyebrow, title, sub, lead }: { eyebrow: string; title: string; sub?: string; lead?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: t.space.lg, gap: t.space.sm }}>
      {/* Pulled left by the back button's own padding, so its arrow lines up with the title. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, marginLeft: -t.space.sm }}>
        <IconButton glyph="arrow.back" accessibilityLabel="Back" onPress={() => router.back()} />
        <Kicker numberOfLines={1} style={{ flex: 1 }}>
          {eyebrow}
        </Kicker>
      </View>
      {lead ? <View style={{ marginTop: t.space.xs }}>{lead}</View> : null}
      <Display size={32} numberOfLines={2}>
        {title}
      </Display>
      {sub ? <Body tone="muted">{sub}</Body> : null}
    </View>
  );
}
