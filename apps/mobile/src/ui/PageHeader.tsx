import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Display, Kicker } from './Text';
import { TextButton } from './TextButton';

/**
 * Top of a pushed screen. The accent kicker and a Back text button share the first row, where the
 * app's brand used to be, then an optional lead (e.g. avatar), the poster title and a sub-line (ADR 0042).
 * `meta` is a line the screen builds itself under the title, for icons with labels (a profile's
 * share status, ADR 0045).
 */
export function PageHeader({ eyebrow, title, sub, lead, meta }: { eyebrow: string; title: string; sub?: string; lead?: ReactNode; meta?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: t.space.lg, gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <Kicker numberOfLines={1} style={{ flex: 1 }}>
          {eyebrow}
        </Kicker>
        <TextButton label="Back" glyph="arrow.back" onPress={() => router.back()} />
      </View>
      {lead ? <View style={{ marginTop: t.space.xs }}>{lead}</View> : null}
      <Display size={t.type.page} numberOfLines={2}>
        {title}
      </Display>
      {sub ? <Body tone="muted">{sub}</Body> : null}
      {meta}
    </View>
  );
}
