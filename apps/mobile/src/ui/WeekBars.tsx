import { memo } from 'react';
import { View } from 'react-native';
import Svg, { G, Line, Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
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
}

/**
 * Weeks side by side (the Progress tab's diet and sleep weeks): one bar per week from zero, with an
 * optional range band and up to two marks across each column, so intake reads against its target
 * and the expenditure estimate in one look. A week with no value leaves its column empty. Sizes and
 * colours come from the theme; screen readers hear `summary`.
 */
export const WeekBars = memo(function WeekBars({ width, bars, first, last, format, summary, height: tall }: { width: number; bars: readonly WeekBar[]; first: string; last: string; format: (v: number) => string; summary: string; height?: number }) {
  const t = useTheme();
  const height = tall ?? t.size.chart;
  const axis = t.space.xl + t.space.md;
  const pad = t.space.sm;
  const plotW = Math.max(t.space.xl, width - axis);
  const values = bars.flatMap((b) => [b.value, b.high ?? null, ...(b.marks ?? [])]).filter((v): v is number => v != null);
  if (!values.length) return <View style={{ width, height }} accessible accessibilityLabel={summary} />;
  const hi = Math.max(...values) || 1;
  const colW = (plotW - pad * 2) / Math.max(1, bars.length);
  const barW = Math.max(t.size.line, colW - t.space.sm);
  const yOf = (v: number) => pad + (1 - v / hi) * (height - pad * 2);
  const base = height - pad;
  return (
    <View style={{ width, gap: t.space.xs }} accessible accessibilityLabel={summary}>
      <View style={{ flexDirection: 'row', height }} importantForAccessibility="no-hide-descendants">
        <View style={{ width: axis, height, justifyContent: 'space-between', paddingVertical: pad }}>
          <Label numberOfLines={1}>{format(hi)}</Label>
          <Label numberOfLines={1}>{format(0)}</Label>
        </View>
        <Svg width={plotW} height={height}>
          {bars.map((b, i) => {
            const x = pad + i * colW + (colW - barW) / 2;
            return (
              <G key={b.key}>
                {b.low != null && b.high != null ? <Rect x={pad + i * colW} y={yOf(b.high)} width={colW} height={Math.max(1, yOf(b.low) - yOf(b.high))} fill={t.colors.accentSoft} /> : null}
                {b.value != null ? <Rect x={x} y={yOf(b.value)} width={barW} height={Math.max(0, base - yOf(b.value))} fill={t.colors.accent} /> : null}
                {(b.marks ?? []).map((m, j) =>
                  m == null ? null : <Line key={j} x1={pad + i * colW} x2={pad + (i + 1) * colW} y1={yOf(m)} y2={yOf(m)} stroke={j === 0 ? t.colors.ink : t.colors.inkMuted} strokeWidth={t.size.line / 2} strokeDasharray={j === 0 ? undefined : '4 3'} />,
                )}
              </G>
            );
          })}
          <Line x1={0} y1={base} x2={plotW} y2={base} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
        </Svg>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginLeft: axis }} importantForAccessibility="no-hide-descendants">
        <Label numberOfLines={1}>{first}</Label>
        <Label numberOfLines={1}>{last}</Label>
      </View>
    </View>
  );
});
