import { View } from 'react-native';
import type { ResolvedUnits } from '@swole/shared';
import { formatLength } from '../../lib/elapsed';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { Segmented } from '../../ui/Segmented';
import { StatCell, type Stat } from '../../ui/StatStrip';
import { Label } from '../../ui/Text';
import { shortDate } from '../exercises/present';
import { formatStat } from './format';
import { WINDOWS, moved, type Totals, type TrainingWindow, type WindowDays } from './window';

/**
 * Home's numbers (ADR 0067): workouts, volume, duration and distance over the last 7, 14 or 30 days, all
 * on one card, with how it moved against the same number of days before: plus in green,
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
  return (
    <Card gap="md">
      <Segmented inCard="top" label="Days shown" options={WINDOWS.map((d) => ({ value: d, label: `${d} days`, says: `Last ${d} days` }))} value={days} onChange={onDays} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space.lg }}>
        {cells.map(({ key, stat, text }) => {
          const by = change && moved(change[key], text);
          return (
            <View
              key={key}
              accessible
              accessibilityLabel={`${stat.label}, ${text(totals[key])}${change ? `, ${by ? `${by.up ? 'up' : 'down'} ${by.text.slice(1)}` : 'no change'} on the ${days} days before` : ''}`}
              style={{ width: '50%', paddingRight: t.space.sm, gap: t.space.xs }}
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
      <Label>{shortSince ? `Compared with the ${days} days before, when you had only started (${shortDate(shortSince)})` : change ? `Compared with the ${days} days before` : `Trends show once you have trained for more than ${days} days`}</Label>
    </Card>
  );
}
