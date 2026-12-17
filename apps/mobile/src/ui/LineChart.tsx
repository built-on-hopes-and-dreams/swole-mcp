import { Pressable, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Polygon, Polyline, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

export interface ChartPoint {
  key: string;
  value: number;
  /** What a screen reader hears for this point ("12 Dec, 116 kg"). */
  label: string;
  /** A ring in this colour marks the point (a medal, say). */
  ring?: string;
  /** Not final yet (the workout still running): drawn hollow, joined to the point before by a dotted line. Only the last point may be pending. */
  pending?: boolean;
}

const PAD_X = 10;
const PAD_Y = 12;
/** Width kept for the value labels on the left. */
const AXIS_W = 56;
/** How strong the fill under the line is where it meets the line; it fades to nothing at the bottom. */
const AREA_TOP = 0.28;
/** Radius of the soft halo round the selected point. */
const HALO_R = 14;

/**
 * One series over time, oldest first (ADR 0024 charts). A 3 px line in the accent gradient over
 * a fill that fades down from it (ADR 0032), an 8 px dot per point, the selected one larger,
 * filled and haloed. The whole plot is one tap target: a tap picks
 * the nearest point, so a thumb never has to hit the dot itself. Screen readers get one adjustable
 * element (adjust it to move between points). Two quiet labels give the range (`format`
 * writes them); the lowest-is-best metrics flip with `invert`, so up always means better. A
 * `pending` point (one that can still change) hangs off the line by a dotted segment.
 */
export function LineChart({
  points,
  width,
  height = 160,
  selected,
  onSelect,
  format,
  invert = false,
}: {
  points: readonly ChartPoint[];
  width: number;
  height?: number;
  selected?: string;
  onSelect: (key: string) => void;
  format: (value: number) => string;
  invert?: boolean;
}) {
  const t = useTheme();
  if (points.length === 0) return <View style={{ width, height }} />;
  const plotW = Math.max(40, width - AXIS_W);
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const n = points.length;
  const xOf = (i: number) => (n === 1 ? plotW / 2 : PAD_X + (i / (n - 1)) * (plotW - PAD_X * 2));
  const yOf = (v: number) => {
    if (max === min) return height / 2;
    const f = (v - min) / span;
    return PAD_Y + (invert ? f : 1 - f) * (height - PAD_Y * 2);
  };
  const xy = points.map((p, i) => [xOf(i), yOf(p.value)] as const);
  const at = points.findIndex((p) => p.key === selected);
  // The solid line runs through the final points only; any pending point joins by a dotted segment.
  const solid = xy.filter((_, i) => !points[i]!.pending);
  const nearest = (x: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xy[i]![0] - x) < Math.abs(xy[best]![0] - x)) best = i;
    return best;
  };
  const top = invert ? min : max;
  const bottom = invert ? max : min;

  return (
    <View style={{ flexDirection: 'row', width, height }}>
      <View style={{ width: AXIS_W, height, justifyContent: 'space-between', paddingVertical: PAD_Y - 8 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Label numberOfLines={1} style={{ fontSize: 11 }}>{format(top)}</Label>
        {max !== min ? <Label numberOfLines={1} style={{ fontSize: 11 }}>{format(bottom)}</Label> : null}
      </View>
      <View style={{ width: plotW, height }}>
        <Svg width={plotW} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Line x1={0} x2={plotW} y1={PAD_Y} y2={PAD_Y} stroke={t.colors.line} strokeWidth={1} />
          <Line x1={0} x2={plotW} y1={height - PAD_Y} y2={height - PAD_Y} stroke={t.colors.line} strokeWidth={1} />
          <Defs>
            {/* In plot units, not the line's own box: a flat series has a box of no height, and a gradient on that is not drawn. */}
            <LinearGradient id="chart-line" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={plotW} y2={0}>
              <Stop offset="0" stopColor={t.colors.accentEnd} />
              <Stop offset="1" stopColor={t.colors.accent} />
            </LinearGradient>
            <LinearGradient id="chart-area" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={t.colors.accent} stopOpacity={AREA_TOP} />
              <Stop offset="1" stopColor={t.colors.accent} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {solid.length >= 2 ? (
            <Polygon
              points={[...solid.map(([x, y]) => `${x},${y}`), `${solid[solid.length - 1]![0]},${height - PAD_Y}`, `${solid[0]![0]},${height - PAD_Y}`].join(' ')}
              fill="url(#chart-area)"
            />
          ) : null}
          {solid.length >= 2 ? (
            <Polyline points={solid.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke="url(#chart-line)" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
          ) : null}
          {points.map((p, i) =>
            i > 0 && (p.pending || points[i - 1]!.pending) ? (
              <Line key={`dot-${p.key}`} x1={xy[i - 1]![0]} y1={xy[i - 1]![1]} x2={xy[i]![0]} y2={xy[i]![1]} stroke={t.colors.accent} strokeWidth={2} strokeDasharray="0 5" strokeLinecap="round" />
            ) : null,
          )}
          {points.map((p, i) => {
            const [x, y] = xy[i]!;
            const on = p.key === selected;
            return [
              on ? <Circle key={`halo-${p.key}`} cx={x} cy={y} r={HALO_R} fill={t.colors.accentSoft} /> : null,
              <Circle
                key={p.key}
                cx={x}
                cy={y}
                r={on ? 6 : 4}
                fill={on ? t.colors.accent : t.colors.canvas}
                stroke={p.ring ?? t.colors.accent}
                strokeWidth={p.ring ? 2.5 : 2}
                strokeDasharray={p.pending && !on ? '3 2' : undefined}
              />,
            ];
          })}
          {at >= 0 ? <Line x1={xy[at]![0]} x2={xy[at]![0]} y1={PAD_Y} y2={height - PAD_Y} stroke={t.colors.inkMuted} strokeWidth={1} strokeDasharray="3 3" /> : null}
        </Svg>
        <Pressable
          onPress={(ev) => onSelect(points[nearest(ev.nativeEvent.locationX)]!.key)}
          accessibilityRole="adjustable"
          accessibilityLabel="Chart"
          accessibilityValue={{ text: at >= 0 ? points[at]!.label : `${n} sessions. Adjust to pick one` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
          onAccessibilityAction={(ev) => {
            const from = at >= 0 ? at : n;
            const next = ev.nativeEvent.actionName === 'increment' ? Math.min(n - 1, from + 1) : ev.nativeEvent.actionName === 'decrement' ? Math.max(0, from - 1) : from === n ? n - 1 : from;
            onSelect(points[next]!.key);
          }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
      </View>
    </View>
  );
}
