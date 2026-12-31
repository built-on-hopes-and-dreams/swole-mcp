import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { View, useWindowDimensions } from 'react-native';
import type { GlyphSlot, ResolvedUnits } from '@swole/shared';
import { formatLength } from '../../lib/elapsed';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { middleLine } from '../../ui/energy';
import { RollingFigure } from '../../ui/RollingFigure';
import { Segmented } from '../../ui/Segmented';
import { Figure, Label } from '../../ui/Text';
import { formatStat } from './format';
import { STAT_GLYPH } from './RecapParts';
import { WINDOWS, moved, type Totals, type TrainingWindow, type WindowDays } from './window';

interface Cell {
  key: keyof Totals;
  label: string;
  icon: GlyphSlot;
  text: (n: number) => string;
}
/** Text is laid out in whole pixels: what a value may come out wider than measured, dp. */
const SLACK = 2;

/**
 * Home's numbers (ADR 0067): duration and volume, the long ones, over workouts and distance (sets, where nothing went a distance) over the last 7, 14 or 30 days,
 * two and two on either side of a line down the middle, each turned toward it. Under each, how it moved against the same number of days
 * before: plus in green, minus in red, in the stat's own unit, so it is true after a week off too, when a percentage would have nothing to
 * divide by. The digits roll when the days or a number change.
 */
export function TrainingCard({ days, onDays, window: { totals, change }, units }: { days: WindowDays; onDays: (d: WindowDays) => void; window: TrainingWindow; units: ResolvedUnits }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const cells: Cell[] = [
    { key: 'durationMs', label: 'Duration', icon: 'timer', text: formatLength },
    { key: 'volumeKg', label: 'Volume', icon: STAT_GLYPH.volume, text: (n) => formatStat('load', n, units) },
    { key: 'workouts', label: 'Workouts', icon: 'dumbbell', text: (n) => formatStat('count', n, units) },
    totals.distanceM || change?.distanceM
      ? { key: 'distanceM', label: 'Distance', icon: 'distance', text: (n) => formatStat('distance', n, units) }
      : { key: 'sets', label: 'Sets', icon: STAT_GLYPH.sets, text: (n) => formatStat('count', n, units) },
  ];
  const full = t.type.stat * Math.min(fontScale, FIXED_TEXT_MAX);
  const values = cells.map((c) => c.text(totals[c.key]));
  const { size, half, measured } = useOneSize(values, full);
  return (
    <Card gap="md" aura>
      <Segmented inCard="top" label="Days shown" options={WINDOWS.map((d) => ({ value: d, label: `${d} days`, says: `Last ${d} days` }))} value={days} onChange={onDays} />
      <View>
        {measured}
        {/* The line both sides turn to, fading at its ends. */}
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: '50%', marginLeft: -t.effects.hairline / 2, ...middleLine(t) }} />
        <View style={{ gap: t.space.lg }}>
          {[0, 2].map((row) => (
            <View key={row} style={{ flexDirection: 'row', gap: 2 * t.space.md }}>
              {cells.slice(row, row + 2).map((c, side) => (
                <Side key={side} cell={c} toLeft={side === 0} value={values[row + side]!} by={change ? moved(change[c.key], c.text) : undefined} days={days} size={size} onWidth={row === 0 && side === 0 ? half : undefined} />
              ))}
            </View>
          ))}
        </View>
      </View>
    </Card>
  );
}

/** One number, set against the middle line: the left one's words end there, the right one's start there. */
function Side({ cell: c, toLeft, value, by, days, size, onWidth }: { cell: Cell; toLeft: boolean; value: string; /** How it moved; undefined when there is nothing to compare with. */ by: ReturnType<typeof moved> | undefined; days: WindowDays; size: number; onWidth?: (width: number) => void }) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${c.label}, ${value}${by === undefined ? '' : `, ${by ? `${by.up ? 'up' : 'down'} ${by.text.slice(1)}` : 'no change'} on the ${days} days before`}`}
      onLayout={onWidth && ((e) => onWidth(e.nativeEvent.layout.width))}
      style={{ flex: 1, alignItems: toLeft ? 'flex-end' : 'flex-start', gap: t.space.xs }}
    >
      <View style={{ flexDirection: toLeft ? 'row-reverse' : 'row', alignItems: 'center', gap: t.space.xs }}>
        <Glyph name={c.icon} size={t.type.kickerGlyph} color={t.colors.inkMuted} />
        <Label numberOfLines={1} style={{ flexShrink: 1 }}>
          {c.label}
        </Label>
      </View>
      <RollingFigure text={value} size={size} />
      {by !== undefined ? (
        <Label numberOfLines={1} style={{ fontWeight: '700', color: by ? (by.up ? t.colors.done : t.colors.danger) : t.colors.inkMuted }}>
          {by ? by.text : 'No change'}
        </Label>
      ) : null}
    </View>
  );
}

/** The one size at which the longest value fits its side: measured on the values themselves, drawn once unseen, before the frame shows. */
function useOneSize(values: readonly string[], full: number) {
  const refs = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const [side, setSide] = useState(0);
  const [longest, setLongest] = useState(0);
  const said = values.join('|');
  const measure = useCallback(() => {
    let most = 0;
    for (const v of refs.current) v?.measure((_x, _y, width) => void (most = Math.max(most, Math.ceil(width))));
    setLongest(most);
  }, []);
  useLayoutEffect(measure, [measure, said, full]);
  const size = side && longest + SLACK > side ? Math.floor((full * side) / (longest + SLACK)) : full;
  const measured = (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', width: UNBOUND, opacity: 0, alignItems: 'flex-start' }}>
      {values.map((v, i) => (
        <View key={i} collapsable={false} ref={(r) => void (refs.current[i] = r)}>
          <Figure size={full} allowFontScaling={false} numberOfLines={1}>
            {v}
          </Figure>
        </View>
      ))}
    </View>
  );
  return { size, half: setSide, measured };
}
/** Wider than any value, so measuring never wraps or cuts one. */
const UNBOUND = 4000;
