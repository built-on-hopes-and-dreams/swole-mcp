import { View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';
import type { RadarAxisId, RadarValue } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';

/** Rings of the web, as shares of its size. */
const RINGS = [1 / 3, 2 / 3, 1];

/**
 * How the work divides over the body, as a web with one corner per region (ADR 0067). The outer ring is
 * the region that took the most, so the shape shows the balance whatever the amounts; every corner says
 * its share in words. `lit`: the corner of the muscle chosen on the body.
 */
export function MuscleRadar({ values, lit, width }: { values: readonly RadarValue[]; lit: RadarAxisId | null; width: number }) {
  const t = useTheme();
  // The words are drawn in the picture, so they take the phone's text size here, up to what fits beside the web.
  const size = t.type.kicker.size * Math.min(useWindowDimensions().fontScale, FIXED_TEXT_MAX);
  const line = size + 3;
  const side = size * 7;
  const r = Math.max(40, Math.min((width - side * 2) / 2, 120));
  const height = r * 2 + line * 5;
  const cx = width / 2;
  const cy = height / 2;
  const most = Math.max(...values.map((v) => v.share));
  const at = (i: number, far: number): [number, number] => {
    const a = -Math.PI / 2 + (i / values.length) * Math.PI * 2;
    return [cx + Math.cos(a) * r * far, cy + Math.sin(a) * r * far];
  };
  const shape = (far: (i: number) => number) => values.map((_, i) => at(i, far(i)).join(',')).join(' ');
  const percent = (share: number) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);
  const said = [...values].filter((v) => v.share > 0).sort((a, b) => b.share - a.share);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Share of the work by region. ${said.map((v) => `${v.label} ${percent(v.share)}`).join(', ')}`}>
      <Svg width={width} height={height}>
        {RINGS.map((far) => (
          <Polygon key={far} points={shape(() => far)} fill="none" stroke={t.colors.line} strokeWidth={t.effects.hairline} />
        ))}
        {values.map((v, i) => {
          const [x, y] = at(i, 1);
          return <Line key={v.id} x1={cx} y1={cy} x2={x} y2={y} stroke={v.id === lit ? t.colors.accent : t.colors.line} strokeWidth={t.effects.hairline} />;
        })}
        {most > 0 ? <Polygon points={shape((i) => values[i]!.share / most)} fill={t.colors.accentSoft} stroke={t.colors.accent} strokeWidth={t.effects.stroke} strokeLinejoin="round" /> : null}
        {values.map((v, i) => {
          if (most <= 0 || v.share <= 0) return null;
          const [x, y] = at(i, v.share / most);
          return <Circle key={v.id} cx={x} cy={y} r={v.id === lit ? t.size.dot * 0.8 : t.size.dot / 2} fill={t.colors.accent} />;
        })}
        {values.map((v, i) => {
          const [x, y] = at(i, 1);
          const dx = x - cx;
          const anchor = Math.abs(dx) < r * 0.2 ? 'middle' : dx > 0 ? 'start' : 'end';
          const gap = anchor === 'middle' ? 0 : dx > 0 ? t.space.sm : -t.space.sm;
          // Two lines, set above the top corner, below the bottom ones, and level with the sides.
          const top = y + (y < cy - r * 0.8 ? -line - 4 : y > cy + r * 0.8 ? line : 0);
          return [
            <SvgText key={`${v.id}-name`} x={x + gap} y={top} fill={v.id === lit ? t.colors.accent : t.colors.ink} fontFamily={t.fonts.body} fontWeight="700" fontSize={size} textAnchor={anchor}>
              {v.label}
            </SvgText>,
            <SvgText key={`${v.id}-share`} x={x + gap} y={top + line} fill={t.colors.inkMuted} fontFamily={t.fonts.body} fontWeight="500" fontSize={size} textAnchor={anchor}>
              {percent(v.share)}
            </SvgText>,
          ];
        })}
      </Svg>
    </View>
  );
}
