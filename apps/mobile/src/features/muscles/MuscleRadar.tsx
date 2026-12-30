import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import type { RadarAxisId, RadarValue } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Label } from '../../ui/Text';
import { cornerAt, radarLayout, textMax, type Box, type RadarLayout } from './radarLayout';

/** Rings of the web, as shares of its size. */
const RINGS = [1 / 3, 2 / 3, 1];

/**
 * How the work divides over the body, as a web with one corner per region (ADR 0067). The outer ring is
 * the region that took the most, so the shape shows the balance whatever the amounts; every corner says
 * its share under its name. `lit`: the corner of the muscle chosen on the body. The words are measured, and the web
 * takes the room they leave (radarLayout).
 */
export function MuscleRadar({ values, lit, width }: { values: readonly RadarValue[]; lit: RadarAxisId | null; width: number }) {
  const t = useTheme();
  const words = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const [boxes, setBoxes] = useState<readonly Box[] | null>(null);
  const percent = (share: number) => (share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`);
  const measure = useCallback(() => {
    // The new architecture answers at once, so the web is right in its first frame.
    const next = words.current.map((v): Box => {
      let box: Box = { width: 0, height: 0 };
      v?.measure((_x, _y, w, h) => void (box = { width: Math.ceil(w), height: Math.ceil(h) }));
      return box;
    });
    if (next.some((b) => !b.width)) return;
    setBoxes((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  }, []);
  const said = values.map((v) => `${v.label} ${percent(v.share)}`).join(', ');
  useLayoutEffect(measure, [measure, said]);
  const l = boxes?.length === values.length ? radarLayout(boxes, width, t.space.sm) : null;
  const most = Math.max(...values.map((v) => v.share));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Share of the work by region. ${[...values].filter((v) => v.share > 0).sort((a, b) => b.share - a.share).map((v) => `${v.label} ${v.share < 0.01 ? 'under 1%' : percent(v.share)}`).join(', ')}`}
      style={{ width, height: l?.height ?? width }}
    >
      {l ? <Web values={values} lit={lit} most={most} layout={l} width={width} /> : null}
      {values.map((v, i) => (
        <View
          key={v.id}
          ref={(el) => void (words.current[i] = el)}
          collapsable={false}
          onLayout={measure}
          style={{ position: 'absolute', left: l?.labels[i]!.x ?? 0, top: l?.labels[i]!.y ?? 0, opacity: l ? 1 : 0, alignItems: 'center' }}
        >
          <Label maxFontSizeMultiplier={textMax(width)} numberOfLines={1} tone={v.id === lit ? 'accent' : 'ink'} style={{ fontWeight: '700' }}>
            {v.label}
          </Label>
          <Label maxFontSizeMultiplier={textMax(width)} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
            {percent(v.share)}
          </Label>
        </View>
      ))}
    </View>
  );
}

/** The web itself: its rings and spokes, the shape of the shares, and a dot on each. */
function Web({ values, lit, most, layout: { r, cx, cy, height }, width }: { values: readonly RadarValue[]; lit: RadarAxisId | null; most: number; layout: RadarLayout; width: number }) {
  const t = useTheme();
  const at = (i: number, far: number): [number, number] => {
    const [dx, dy] = cornerAt(i, values.length);
    return [cx + dx * r * far, cy + dy * r * far];
  };
  const shape = (far: (i: number) => number) => values.map((_, i) => at(i, far(i)).join(',')).join(' ');
  return (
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
    </Svg>
  );
}
