import { View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Display, Kicker, displayLineHeight, type Tone } from './Text';

export interface Stat {
  label: string;
  value: string;
  tone?: Tone;
}

/**
 * One stat: its label in the kicker style, its value in the poster face at `type.stat` (ADR 0032,
 * 0033). The value's line has a fixed height and the value sits at its foot, so values in a row
 * share one bottom line even when one shrinks to fit. A screen reader hears the cell as one item:
 * label, then value.
 */
function StatCell({ stat: s, style }: { stat: Stat; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${s.label}, ${s.value}`} style={[{ flex: 1, gap: t.space.xs }, style]}>
      <Kicker tone="muted" numberOfLines={1}>
        {s.label}
      </Kicker>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: displayLineHeight(t, t.type.stat) }}>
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
