import Svg, { Line } from 'react-native-svg';
import type { ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { axisWidth } from './axis';
import { Label } from './Text';

/** A chart's measures: its width beside the labels of its top and bottom value, and where a value stands in it. */
export function usePlot({ width, height, values, format }: { width: number; height: number; values: readonly number[]; format: (y: number) => string }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const pad = t.space.sm;
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const axis = values.length ? axisWidth(t, [format(hi), format(lo)], width, fontScale) : 0;
  return { pad, lo, hi, axis, plotW: Math.max(t.space.xl, width - axis), yOf: (y: number) => (hi === lo ? height / 2 : pad + (1 - (y - lo) / (hi - lo)) * (height - pad * 2)) };
}

/** A chart's frame with its base line (`children` are drawn in it): its top and bottom value beside the plot, its first and last under it. Screen readers hear `summary`. */
export function PlotFrame({ width, height, axis, plotW, onPress, high, low, first, last, inset = 0, summary, children }: { width: number; height: number; axis: number; plotW: number; /** Pressed at this far across the plot. */ onPress?: (x: number) => void; high: string; /** Null where every value is the same. */ low: string | null; first: string; last: string; /** The labels stand this far in, level with the outer dots. */ inset?: number; summary: string; children: ReactNode }) {
  const t = useTheme();
  const base = height - t.space.sm;
  const plot = (
    <Svg width={plotW} height={height}>
      <Line x1={0} y1={base} x2={plotW} y2={base} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
      {children}
    </Svg>
  );
  return (
    <View style={{ width, gap: t.space.xs }} accessible accessibilityLabel={summary}>
      <View style={{ flexDirection: 'row', height }}>
        <View style={{ width: axis, height, justifyContent: low === null ? 'center' : 'space-between', paddingVertical: inset }} importantForAccessibility="no-hide-descendants">
          <Label numberOfLines={1}>{high}</Label>
          {low === null ? null : <Label numberOfLines={1}>{low}</Label>}
        </View>
        {onPress ? (
          <Pressable onPress={(e) => onPress(e.nativeEvent.locationX)} style={{ width: plotW, height }}>
            {plot}
          </Pressable>
        ) : (
          plot
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginLeft: axis }} importantForAccessibility="no-hide-descendants">
        <Label numberOfLines={1}>{first}</Label>
        <Label numberOfLines={1}>{last}</Label>
      </View>
    </View>
  );
}

/** A dashed line across a plot: a reference, not a reading. */
export function Guide({ x1, y1, x2, y2, quiet }: { x1: number; y1: number; x2: number; y2: number; /** Joins two readings; fainter than a reference. */ quiet?: boolean }) {
  const t = useTheme();
  return <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={quiet ? t.colors.inkMuted : t.colors.edge} strokeWidth={t.effects.hairline} strokeDasharray={t.effects.dash.guide} />;
}
