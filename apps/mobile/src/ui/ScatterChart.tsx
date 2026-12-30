import { PlotFrame, usePlot } from './PlotFrame';
import { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

export interface ScatterPoint {
  key: string;
  x: number;
  y: number;
}

/**
 * One dot per pair (a session's change against the night before): x across, y up,
 * with optional reference lines (a sleep need across x, no change on y) so each dot reads as "short
 * night, worse session" at a glance. Axis labels at the ends; screen readers hear `summary`, which
 * carries the counts. Sizes and colours come from the theme.
 */
export const ScatterChart = memo(function ScatterChart({
  width,
  points,
  xRef,
  yRef,
  formatX,
  formatY,
  summary,
}: {
  width: number;
  points: readonly ScatterPoint[];
  xRef?: number | null;
  yRef?: number | null;
  formatX: (x: number) => string;
  formatY: (y: number) => string;
  summary: string;
}) {
  const t = useTheme();
  const height = t.size.chart;
  const { pad, lo: yLo, hi: yHi, axis, plotW, yOf } = usePlot({ width, height, values: [...points.map((p) => p.y), ...(yRef != null ? [yRef] : [])], format: formatY });
  if (!points.length) return <View style={{ width, height }} accessible accessibilityLabel={summary} />;
  const xs = [...points.map((p) => p.x), ...(xRef != null ? [xRef] : [])];
  const [xLo, xHi] = [Math.min(...xs), Math.max(...xs)];
  const xOf = (x: number) => (xHi === xLo ? plotW / 2 : pad + ((x - xLo) / (xHi - xLo)) * (plotW - pad * 2));
  return (
    <PlotFrame width={width} height={height} axis={axis} high={formatY(yHi)} low={formatY(yLo)} first={formatX(xLo)} last={formatX(xHi)} inset={pad} summary={summary}>
      <Svg width={plotW} height={height}>
        <Line x1={0} y1={height - pad} x2={plotW} y2={height - pad} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
        {yRef != null ? <Line x1={0} y1={yOf(yRef)} x2={plotW} y2={yOf(yRef)} stroke={t.colors.edge} strokeWidth={t.effects.hairline} strokeDasharray={t.effects.dash.guide} /> : null}
        {xRef != null ? <Line x1={xOf(xRef)} y1={0} x2={xOf(xRef)} y2={height} stroke={t.colors.edge} strokeWidth={t.effects.hairline} strokeDasharray={t.effects.dash.guide} /> : null}
        {points.map((p) => (
          <Circle key={p.key} cx={xOf(p.x)} cy={yOf(p.y)} r={t.size.dot / 2} fill={t.colors.accent} />
        ))}
      </Svg>
    </PlotFrame>
  );
});
