import { memo } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** A value on a day; `x` is the day's number (calendar dayNumber), so gaps between days stay gaps. */
export interface TimePoint {
  x: number;
  y: number;
}

/**
 * Values over calendar time (the weight trend, body fat by method, one tape site): raw readings as
 * dots, an optional smoothed line through them, shaded days (cycle markers, B-7) and a marked day
 * (a phase's start). Unlike LineChart (ADR 0024, one point per workout, evenly spaced) the x axis is
 * time, so a week without weigh-ins shows as a week. Tapping picks the nearest reading; screen readers
 * hear `summary`. Sizes come from the theme (`size.chart`, `size.dot`, `size.line`).
 */
export const TimeChart = memo(function TimeChart({
  width,
  from,
  to,
  dots,
  line,
  shade = [],
  marker,
  selected,
  onSelect,
  format,
  summary,
  height: tall,
}: {
  width: number;
  /** The chart's height; the theme's `size.chart` when left out (`size.chartSmall` for small multiples). */
  height?: number;
  /** First and last day number shown. */
  from: number;
  to: number;
  dots: readonly TimePoint[];
  line?: readonly TimePoint[];
  shade?: readonly number[];
  marker?: number | null;
  selected?: number | null;
  onSelect?: (x: number) => void;
  /** The axis labels: the top and bottom values. */
  format: (y: number) => string;
  summary: string;
}) {
  const t = useTheme();
  const height = tall ?? t.size.chart;
  const axis = t.space.xl + t.space.md;
  const pad = t.space.sm;
  const plotW = Math.max(t.space.xl, width - axis);
  const ys = [...dots.map((d) => d.y), ...(line ?? []).map((d) => d.y)];
  if (!ys.length) return <View style={{ width, height }} accessible accessibilityLabel={summary} />;
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = hi - lo || 1;
  const days = Math.max(1, to - from);
  const xOf = (x: number) => pad + ((x - from) / days) * (plotW - pad * 2);
  const yOf = (y: number) => (hi === lo ? height / 2 : pad + (1 - (y - lo) / span) * (height - pad * 2));
  const dayW = Math.max(1, (plotW - pad * 2) / days);
  const pick = (px: number) => {
    if (!onSelect || !dots.length) return;
    let best = dots[0]!;
    for (const d of dots) if (Math.abs(xOf(d.x) - px) < Math.abs(xOf(best.x) - px)) best = d;
    onSelect(best.x);
  };
  return (
    <View style={{ flexDirection: 'row', width, height }} accessible accessibilityLabel={summary}>
      <View style={{ width: axis, height, justifyContent: 'space-between', paddingVertical: pad }} importantForAccessibility="no-hide-descendants">
        <Label numberOfLines={1}>{format(hi)}</Label>
        <Label numberOfLines={1}>{format(lo)}</Label>
      </View>
      <Pressable onPress={(e) => pick(e.nativeEvent.locationX)} style={{ width: plotW, height }}>
        <Svg width={plotW} height={height}>
          {shade.map((x) => (
            <Rect key={`s${x}`} x={xOf(x) - dayW / 2} y={0} width={dayW} height={height} fill={t.colors.accentSoft} />
          ))}
          <Line x1={0} y1={height - pad} x2={plotW} y2={height - pad} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
          {marker != null && marker >= from && marker <= to ? <Line x1={xOf(marker)} y1={0} x2={xOf(marker)} y2={height} stroke={t.colors.edge} strokeWidth={t.effects.hairline} strokeDasharray={t.effects.dash.guide} /> : null}
          {line && line.length > 1 ? (
            <Polyline points={line.map((p) => `${xOf(p.x)},${yOf(p.y)}`).join(' ')} stroke={t.colors.accent} strokeWidth={t.size.line} fill="none" strokeLinejoin="round" />
          ) : null}
          {dots.map((d, i) => (
            <Circle key={`d${i}`} cx={xOf(d.x)} cy={yOf(d.y)} r={d.x === selected ? t.size.dot : t.size.dot / 2} fill={d.x === selected ? t.colors.accent : t.colors.inkMuted} />
          ))}
        </Svg>
      </Pressable>
    </View>
  );
});
