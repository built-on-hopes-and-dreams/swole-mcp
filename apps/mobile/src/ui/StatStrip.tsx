import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Label, type Tone } from './Text';

export interface Stat {
  label: string;
  value: string;
  tone?: Tone;
}

/** A row of label/value cells split by hairlines. Dashboard numbers, workout totals, summaries. */
export function StatStrip({ stats, size = 18 }: { stats: readonly Stat[]; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.colors.line }}>
      {stats.map((s, i) => (
        <View
          key={s.label}
          style={{ flex: 1, paddingVertical: t.space.md, paddingLeft: i ? t.space.md : 0, borderLeftWidth: i ? 1 : 0, borderColor: t.colors.line, gap: 4 }}
        >
          <Label>{s.label}</Label>
          <Body weight="700" tone={s.tone ?? 'ink'} style={{ fontSize: size, lineHeight: size * 1.25 }} numberOfLines={1} adjustsFontSizeToFit>
            {s.value}
          </Body>
        </View>
      ))}
    </View>
  );
}
