import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Masthead } from './Masthead';
import { Body, Display, Kicker } from './Text';
import { TextButton } from './TextButton';

/** Top of a pushed screen: masthead with Back, optional lead (e.g. avatar), accent kicker, poster title, sub-line. */
export function PageHeader({ eyebrow, title, sub, lead }: { eyebrow: string; title: string; sub?: string; lead?: ReactNode }) {
  const t = useTheme();
  return (
    <>
      <Masthead right={<TextButton label="Back" glyph="arrow.back" onPress={() => router.back()} />} />
      <View style={{ marginTop: t.space.lg, marginBottom: t.space.xl, gap: t.space.sm }}>
        {lead ? <View style={{ marginBottom: t.space.md }}>{lead}</View> : null}
        <Kicker>{eyebrow}</Kicker>
        <Display size={32} numberOfLines={2}>{title}</Display>
        {sub ? <Body tone="muted">{sub}</Body> : null}
      </View>
    </>
  );
}
