import { memo } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import Svg, { G, Line, Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { axisWidth } from './axis';
import { Label } from './Text';

/** One week's column: its bar, an optional range behind it and up to two marks across it. */
export interface WeekBar {
  key: string;
  value: number | null;
  /** A range drawn behind the bar (an estimate's 80% range). */
  low?: number | null;
  high?: number | null;
  /** Marks across the column: the first solid (a target), the second dashed (an estimate). */
  marks?: readonly (number | null)[];
  /** What a screen reader hears for this week ("9 Dec – 15 Dec, 12,400 kg"). */
  says: string;
}

/**
 * Weeks side by side: one bar per week from zero, with an optional range band and up to two marks across each
 * column, so intake reads against its target and the expenditure estimate in one look. A week with no value leaves
 * its column empty. The picked week's bar is lit and the rest are quiet; the whole plot is one touch area, and a tap
 * picks the nearest week. Screen readers get one adjustable element. Sizes and colours come from the theme.
 */
export const WeekBars = memo(function WeekBars({
  width,
  bars,
  first,
  last,
  format,
  label,
  selected,
  onSelect,
}: {
  width: number;
  bars: readonly WeekBar[];
  /** The days the bars run from and to. */
  first: string;
  last: string;
  format: (v: number) => string;
  /** What the bars are ("Volume a week"). */
  label: string;
  selected: string;
  onSelect: (key: string) => void;
}) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const height = t.size.chart;
  const pad = t.space.sm;
  const values = bars.flatMap((b) => [b.value, b.high ?? null, ...(b.marks ?? [])]).filter((v): v is number => v != null);
  const hi = Math.max(0, ...values) || 1;
  const axis = values.length ? axisWidth(t, [format(hi), format(0)], width, fontScale) : 0;
  const plotW = Math.max(t.space.xl, width - axis);
  const colW = plotW / Math.max(1, bars.length);
  const barW = Math.min(t.size.barMost, Math.max(t.size.line, colW - t.space.sm));
  const yOf = (v: number) => pad + (1 - v / hi) * (height - pad * 2);
  const base = height - pad;
  const at = bars.findIndex((b) => b.key === selected);
  const step = (by: number) => onSelect(bars[Math.max(0, Math.min(bars.length - 1, at + by))]!.key);
  return (
    <View style={{ width, gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', height }}>
        <View style={{ width: axis, height, justifyContent: 'space-between' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {values.length ? <Label numberOfLines={1}>{format(hi)}</Label> : null}
          {values.length ? <Label numberOfLines={1}>{format(0)}</Label> : null}
        </View>
        <Pressable
          onPress={(e) => {
            // A screen reader's press comes with no place: it moves between weeks by adjusting.
            const x = e.nativeEvent.locationX;
            if (Number.isFinite(x)) onSelect(bars[Math.max(0, Math.min(bars.length - 1, Math.floor(x / colW)))]!.key);
          }}
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ text: bars[at]?.says }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          style={{ width: plotW, height }}
        >
          <Svg width={plotW} height={height}>
            {bars.map((b, i) => (
              <G key={b.key}>
                {b.low != null && b.high != null ? <Rect x={i * colW} y={yOf(b.high)} width={colW} height={Math.max(t.effects.hairline, yOf(Math.max(0, b.low)) - yOf(b.high))} fill={t.colors.raised} /> : null}
                {b.value ? <Rect x={i * colW + (colW - barW) / 2} y={yOf(b.value)} width={barW} height={base - yOf(b.value)} rx={t.effects.rail / 2} fill={b.key === selected ? t.colors.accent : t.colors.edge} /> : null}
                {(b.marks ?? []).map((m, j) =>
                  m == null ? null : <Line key={j} x1={i * colW} x2={(i + 1) * colW} y1={yOf(m)} y2={yOf(m)} stroke={j === 0 ? t.colors.ink : t.colors.inkMuted} strokeWidth={t.size.line / 2} strokeDasharray={j === 0 ? undefined : t.effects.dash.guide} />,
                )}
              </G>
            ))}
            <Line x1={0} y1={base} x2={plotW} y2={base} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
          </Svg>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginLeft: axis }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Label numberOfLines={1}>{first}</Label>
        <Label numberOfLines={1}>{last}</Label>
      </View>
    </View>
  );
});
