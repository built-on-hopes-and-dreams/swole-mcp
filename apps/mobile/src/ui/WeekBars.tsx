import { memo } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { G, Line, Path, Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from './cellSize';
import { Label } from './Text';

/** One column, a week or a night: its bar, an optional range behind it and up to two marks across it. */
export interface WeekBar {
  key: string;
  /** What is written under it: its first day. */
  from: string;
  value: number | null;
  /** A range drawn behind the bar (an estimate's 80% range). */
  low?: number | null;
  high?: number | null;
  /** Marks across the column: the first solid (a target), the second dashed (an estimate). */
  marks?: readonly (number | null)[];
  /** What a screen reader hears for this week ("9 Dec – 15 Dec, 12,400 kg"). */
  says: string;
}

/** With more weeks than this only every third says its first day. */
const ALL_DAYS = 7;

/**
 * Weeks side by side over the card's full width, a slot of one width each: a bar with a round top from zero, a low quiet one where the week has
 * nothing, with an optional range band and up to two marks across each column, so intake reads against its target and the
 * expenditure estimate in one look. Every bar is lit until one week is picked, then that one alone; the whole plot is one touch area, and a tap
 * picks the nearest week. What a bar comes to is said by the part around it. Screen readers get one adjustable element.
 */
export const WeekBars = memo(function WeekBars({ width, bars, label, selected, onSelect }: { width: number; bars: readonly WeekBar[]; /** What the bars are ("Volume a week"). */ label: string; selected: string | null; onSelect: (key: string) => void }) {
  const t = useTheme();
  const values = bars.flatMap((b) => [b.value, b.high ?? null, ...(b.marks ?? [])]).filter((v): v is number => v != null);
  const hi = Math.max(0, ...values) || 1;
  // One week alone has nothing to be compared with.
  const height = bars.filter((b) => b.value).length > 1 ? t.size.weeks : t.size.chartSmall;
  const slot = width / Math.max(1, bars.length);
  const barW = Math.min(t.size.barMost, slot / 2);
  const round = Math.min(barW / 2, t.radius.sm);
  const yOf = (v: number) => t.space.xs + (1 - v / hi) * (height - t.space.xs);
  const at = bars.findIndex((b) => b.key === selected);
  const step = (by: number) => {
    const to = at < 0 ? bars.length - 1 : Math.max(0, Math.min(bars.length - 1, at + by));
    // At either end there is nowhere further, and picking the picked one again would let go of it.
    if (to !== at) onSelect(bars[to]!.key);
  };
  const bar = (x: number, y: number) => {
    const r = Math.min(round, height - y);
    return `M${x} ${height}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + barW - r}Q${x + barW} ${y} ${x + barW} ${y + r}V${height}Z`;
  };
  return (
    <View style={{ width, gap: t.space.xs }}>
      <Pressable
        onPress={(e) => {
          // A screen reader's press comes with no place: it moves between weeks by adjusting.
          const x = e.nativeEvent.locationX;
          if (Number.isFinite(x)) onSelect(bars[Math.max(0, Math.min(bars.length - 1, Math.floor(x / slot)))]!.key);
        }}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: bars[at < 0 ? bars.length - 1 : at]?.says }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        style={{ width, height }}
      >
        <Svg width={width} height={height}>
          {bars.map((b, i) => (
            <G key={b.key}>
              {b.low != null && b.high != null ? <Rect x={i * slot} y={yOf(b.high)} width={slot} height={Math.max(t.effects.hairline, yOf(Math.max(0, b.low)) - yOf(b.high))} fill={t.colors.raised} /> : null}
              <Path d={bar(i * slot + (slot - barW) / 2, b.value ? Math.min(yOf(b.value), height - t.space.xs) : height - t.space.xs)} fill={b.value ? (selected === null || b.key === selected ? t.colors.accent : t.colors.edge) : t.colors.raised} />
              {(b.marks ?? []).map((m, j) =>
                m == null ? null : <Line key={j} x1={i * slot} x2={(i + 1) * slot} y1={yOf(m)} y2={yOf(m)} stroke={j === 0 ? t.colors.ink : t.colors.inkMuted} strokeWidth={t.size.line / 2} strokeDasharray={j === 0 ? undefined : t.effects.dash.guide} />,
              )}
            </G>
          ))}
        </Svg>
      </Pressable>
      <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {bars.map((b, i) =>
          bars.length <= ALL_DAYS || i % 3 === 0 ? (
            <Label key={b.key} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} adjustsFontSizeToFit minimumFontScale={0.6} style={{ flex: 1, textAlign: bars.length <= ALL_DAYS ? 'center' : 'left', fontSize: t.type.tiny }}>
              {b.from}
            </Label>
          ) : null,
        )}
      </View>
    </View>
  );
});
