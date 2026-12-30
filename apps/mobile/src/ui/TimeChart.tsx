import { memo } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';
import { keyOfDay } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { axisWidth } from './axis';
import { Label } from './Text';

/** A value on a day; `x` is the day's number (calendar dayNumber), so gaps between days stay gaps. */
export interface TimePoint {
  x: number;
  y: number;
}

/** A line over more days than this without a reading is drawn dashed and quiet: it joins two readings, it was not measured. */
const GAP_DAYS = 14;

const MONTH_DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const dayText = (n: number) => MONTH_DAY.format(new Date(`${keyOfDay(n)}T12:00:00`));

/** The parts of a line with no gap in them, of two points or more. */
export function stretches(line: readonly TimePoint[]): TimePoint[][] {
  const out: TimePoint[][] = [];
  line.forEach((p, i) => {
    if (i && p.x - line[i - 1]!.x <= GAP_DAYS) out[out.length - 1]!.push(p);
    else out.push([p]);
  });
  return out.filter((s) => s.length > 1);
}

/**
 * Values over calendar time (the weight trend, body fat by method, one tape site): raw readings as
 * dots, an optional smoothed line through them, shaded days (cycle markers, B-7) and a marked day
 * (a phase's start). Unlike LineChart (ADR 0024, one point per workout, evenly spaced) the x axis is
 * time, so a week without weigh-ins shows as a week, and its first and last day stand under it. Tapping picks the nearest reading; screen readers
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
  /** The chart's height; the theme's `size.chart` when left out (`size.chartSmall` under another chart). */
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
  const { fontScale } = useWindowDimensions();
  const height = tall ?? t.size.chart;
  const pad = t.space.sm;
  const ys = [...dots.map((d) => d.y), ...(line ?? []).map((d) => d.y)];
  if (!ys.length) return <View style={{ width, height }} accessible accessibilityLabel={summary} />;
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = hi - lo || 1;
  const axis = axisWidth(t, [format(hi), format(lo)], width, fontScale);
  const plotW = Math.max(t.space.xl, width - axis);
  const days = Math.max(1, to - from);
  const xOf = (x: number) => pad + ((x - from) / days) * (plotW - pad * 2);
  const yOf = (y: number) => (hi === lo ? height / 2 : pad + (1 - (y - lo) / span) * (height - pad * 2));
  const dayW = Math.max(1, (plotW - pad * 2) / days);
  const pick = (px: number) => {
    // A screen reader's press comes with no place.
    if (!onSelect || !dots.length || !Number.isFinite(px)) return;
    let best = dots[0]!;
    for (const d of dots) if (Math.abs(xOf(d.x) - px) < Math.abs(xOf(best.x) - px)) best = d;
    onSelect(best.x);
  };
  return (
    <View style={{ width, gap: t.space.xs }} accessible accessibilityLabel={summary}>
      <View style={{ flexDirection: 'row', height }}>
        <View style={{ width: axis, height, justifyContent: hi === lo ? 'center' : 'space-between' }} importantForAccessibility="no-hide-descendants">
          <Label numberOfLines={1}>{format(hi)}</Label>
          {hi === lo ? null : <Label numberOfLines={1}>{format(lo)}</Label>}
        </View>
        <Pressable onPress={(e) => pick(e.nativeEvent.locationX)} style={{ width: plotW, height }}>
          <Svg width={plotW} height={height}>
            {shade.map((x) => (
              <Rect key={`s${x}`} x={xOf(x) - dayW / 2} y={0} width={dayW} height={height} fill={t.colors.accentSoft} />
            ))}
            <Line x1={0} y1={height - pad} x2={plotW} y2={height - pad} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
            {marker != null && marker >= from && marker <= to ? <Line x1={xOf(marker)} y1={0} x2={xOf(marker)} y2={height} stroke={t.colors.edge} strokeWidth={t.effects.hairline} strokeDasharray={t.effects.dash.guide} /> : null}
            {stretches(line ?? []).map((s) => (
              <Polyline key={`l${s[0]!.x}`} points={s.map((p) => `${xOf(p.x)},${yOf(p.y)}`).join(' ')} stroke={t.colors.accent} strokeWidth={t.size.line} fill="none" strokeLinejoin="round" />
            ))}
            {(line ?? []).map((p, i) => {
              const before = line![i - 1];
              return before && p.x - before.x > GAP_DAYS ? <Line key={`g${p.x}`} x1={xOf(before.x)} y1={yOf(before.y)} x2={xOf(p.x)} y2={yOf(p.y)} stroke={t.colors.inkMuted} strokeWidth={t.effects.hairline} strokeDasharray={t.effects.dash.guide} /> : null;
            })}
            {dots.map((d, i) => (
              <Circle key={`d${i}`} cx={xOf(d.x)} cy={yOf(d.y)} r={d.x === selected ? t.size.dot : t.size.dot / 2} fill={d.x === selected ? t.colors.accent : t.colors.inkMuted} />
            ))}
          </Svg>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginLeft: axis }} importantForAccessibility="no-hide-descendants">
        <Label numberOfLines={1}>{dayText(from)}</Label>
        <Label numberOfLines={1}>{dayText(to)}</Label>
      </View>
    </View>
  );
});
