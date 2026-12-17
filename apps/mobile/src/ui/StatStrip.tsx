import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Display, Kicker, displayLineHeight, type Tone } from './Text';

export interface Stat {
  label: string;
  value: string;
  tone?: Tone;
  /** A glyph before the label, so a row of stats scans by shape. */
  icon?: GlyphSlot;
  /** A small mark before the value, such as a medal, and what it says to a screen reader. */
  lead?: { mark: ReactNode; label: string };
}

/**
 * One stat: its label in the kicker style, its value in the poster face at `type.stat` (ADR 0032,
 * 0033). The value's line has a fixed height and the value sits at its foot, so values in a row
 * share one bottom line even when one shrinks to fit. A screen reader hears the cell as one item:
 * label, value, then the lead mark ("PRs, 3, best gold medal").
 */
export function StatCell({ stat: s, style }: { stat: Stat; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={[s.label, s.value, s.lead?.label].filter(Boolean).join(', ')} style={[{ flex: 1, gap: t.space.xs }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        {s.icon ? <Glyph name={s.icon} size={t.type.kickerGlyph} color={t.colors.inkMuted} /> : null}
        <Kicker tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {s.label}
        </Kicker>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.xs, height: displayLineHeight(t, t.type.stat) }}>
        {s.lead ? (
          // Centred on the value's line; hidden from screen readers, which hear the cell's label.
          <View style={{ alignSelf: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {s.lead.mark}
          </View>
        ) : null}
        <Display size={t.type.stat} tone={s.tone ?? 'ink'} style={{ flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {s.value}
        </Display>
      </View>
    </View>
  );
}

/** A row of stats, grouped by space only: dashboard numbers, workout totals. */
export function StatStrip({ stats }: { stats: readonly Stat[] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: t.space.md }}>
      {stats.map((s) => (
        <StatCell key={s.label} stat={s} style={{ paddingVertical: t.space.sm }} />
      ))}
    </View>
  );
}
