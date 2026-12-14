import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Label, type Tone } from './Text';

export interface Stat {
  label: string;
  value: string;
  tone?: Tone;
  /** A small mark before the value, such as a medal. */
  lead?: ReactNode;
}

/** A row of label/value cells, grouped by space only (ADR 0017). Dashboard numbers, workout totals. */
export function StatStrip({ stats, size = 18 }: { stats: readonly Stat[]; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: t.space.md }}>
      {stats.map((s, i) => (
        <View
          key={s.label}
          style={{ flex: 1, paddingVertical: t.space.sm, gap: 2 }}
        >
          <Label>{s.label}</Label>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            {s.lead}
            <Body weight="700" tone={s.tone ?? 'ink'} style={{ flexShrink: 1, fontSize: size, lineHeight: size * 1.25 }} numberOfLines={1} adjustsFontSizeToFit>
              {s.value}
            </Body>
          </View>
        </View>
      ))}
    </View>
  );
}
