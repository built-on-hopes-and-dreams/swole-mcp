import { Pressable, View } from 'react-native';
import type { ResolvedUnits } from '@swole/shared';
import { formatLength } from '../../lib/elapsed';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../theme/ThemeProvider';
import { StatCell, type Stat } from '../../ui/StatStrip';
import { Label } from '../../ui/Text';
import { shortDate } from '../exercises/present';
import { formatStat } from './format';
import { WINDOWS, moved, type Totals, type TrainingWindow, type WindowDays } from './window';

/**
 * Home's numbers (ADR 0067): workouts, volume, duration and distance over the last 7, 14 or 30 days, each
 * in its own part of one card, with how it moved against the same number of days before: plus in green,
 * minus in red. The move is in the stat's own unit, so it is true after a week off too, when a
 * percentage would have nothing to divide by.
 */
export function TrainingCard({ days, onDays, window: { totals, change, shortSince }, units }: { days: WindowDays; onDays: (d: WindowDays) => void; window: TrainingWindow; units: ResolvedUnits }) {
  const t = useTheme();
  const cells: { key: keyof Totals; stat: Omit<Stat, 'value'>; text: (n: number) => string }[] = [
    { key: 'workouts', stat: { label: 'Workouts', icon: 'dumbbell' }, text: (n) => formatStat('count', n, units) },
    { key: 'volumeKg', stat: { label: 'Volume', icon: 'plate' }, text: (n) => formatStat('load', n, units) },
    { key: 'durationMs', stat: { label: 'Duration', icon: 'timer' }, text: formatLength },
    { key: 'distanceM', stat: { label: 'Distance', icon: 'distance' }, text: (n) => formatStat('distance', n, units) },
  ];
  const line = { borderColor: t.colors.line };
  return (
    <View style={{ backgroundColor: t.colors.surface, borderRadius: t.radius.md, borderWidth: t.effects.hairline, ...line, overflow: 'hidden' }}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Days shown" style={{ flexDirection: 'row', borderBottomWidth: t.effects.hairline, ...line }}>
        {WINDOWS.map((d, i) => (
          <Pressable
            key={d}
            accessibilityRole="radio"
            accessibilityState={{ checked: d === days }}
            accessibilityLabel={`Last ${d} days`}
            onPress={() => {
              if (d === days) return;
              haptic('go');
              onDays(d);
            }}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 44,
              paddingVertical: t.space.sm,
              alignItems: 'center',
              justifyContent: 'center',
              borderLeftWidth: i ? t.effects.hairline : 0,
              ...line,
              backgroundColor: d === days ? t.colors.accentSoft : pressed ? t.colors.raised : 'transparent',
            })}
          >
            <Label tone={d === days ? 'accent' : 'muted'} style={{ fontWeight: '700' }}>{`${d} days`}</Label>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map(({ key, stat, text }, i) => {
          const by = change && moved(change[key], text);
          return (
            <View
              key={key}
              accessible
              accessibilityLabel={`${stat.label}, ${text(totals[key])}${change ? `, ${by ? `${by.up ? 'up' : 'down'} ${by.text.slice(1)}` : 'no change'} on the ${days} days before` : ''}`}
              style={{ width: '50%', padding: t.space.md, gap: t.space.xs, borderLeftWidth: i % 2 ? t.effects.hairline : 0, borderTopWidth: i > 1 ? t.effects.hairline : 0, ...line }}
            >
              {/* Heard as part of the cell around it. */}
              <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <StatCell stat={{ ...stat, value: text(totals[key]) }} style={{ flex: 0 }} />
              </View>
              {change ? (
                <Label numberOfLines={1} style={{ fontWeight: '700', color: by ? (by.up ? t.colors.done : t.colors.danger) : t.colors.inkMuted }}>
                  {by ? by.text : 'No change'}
                </Label>
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={{ paddingHorizontal: t.space.md, paddingVertical: t.space.sm, borderTopWidth: t.effects.hairline, ...line }}>
        <Label>{shortSince ? `Compared with the ${days} days before, when you had only started (${shortDate(shortSince)})` : change ? `Compared with the ${days} days before` : `Trends show once you have trained for more than ${days} days`}</Label>
      </View>
    </View>
  );
}
