import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { IconButton } from '../../ui/IconButton';
import { Body, Display, Label } from '../../ui/Text';
import { addMonths, dayTitle, monthGrid, monthOf, monthTitle, type MonthKey } from './month';

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * A month of days to pick one from, with arrows to the months beside it: the one calendar every day
 * picker draws (jumping to a food day, a routine's start and last day). `min` and `max` bound what can be
 * picked. `useMarked` gives the days of the month on show that carry a dot; `markLabel` says what it means.
 */
export function DayGrid({
  day,
  today,
  min,
  max,
  onPick,
  useMarked,
  markLabel = '',
}: {
  day: string;
  today: string;
  min?: string;
  max?: string;
  onPick: (day: string) => void;
  /** A hook, called with the first and last day on show. The same one on every render. */
  useMarked?: (from: string, to: string) => ReadonlySet<string>;
  markLabel?: string;
}) {
  const t = useTheme();
  const [month, setMonth] = useState<MonthKey>(monthOf(day));
  const grid = monthGrid(month);
  const marked = (useMarked ?? noMarks)(grid[0]!.day, grid[grid.length - 1]!.day);
  const cell = `${100 / 7}%` as const;
  return (
    <View style={{ gap: t.space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton glyph="arrow.back" accessibilityLabel="Month before" disabled={!!min && month <= monthOf(min)} onPress={() => setMonth(addMonths(month, -1))} />
        <Display size={t.type.heading} numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
          {monthTitle(month, today.slice(0, 4))}
        </Display>
        <IconButton glyph="arrow.forward" accessibilityLabel="Month after" disabled={!!max && month >= monthOf(max)} onPress={() => setMonth(addMonths(month, 1))} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAY_INITIALS.map((d, i) => (
          <Label key={i} style={{ width: cell, textAlign: 'center' }}>
            {d}
          </Label>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {grid.map((g) => {
          const off = (!!max && g.day > max) || (!!min && g.day < min);
          const picked = g.day === day;
          return (
            <Pressable
              key={g.day}
              disabled={off}
              onPress={() => onPick(g.day)}
              accessibilityRole="button"
              accessibilityState={{ selected: picked, disabled: off }}
              accessibilityLabel={`${dayTitle(g.day)}${marked.has(g.day) ? `, ${markLabel}` : ''}`}
              style={{ width: cell, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.sm, backgroundColor: picked ? t.colors.accentSoft : 'transparent', opacity: g.inMonth ? 1 : t.effects.faded }}
            >
              <Body tone={off ? 'muted' : 'ink'} weight={g.day === today ? '700' : '400'}>
                {String(Number(g.day.slice(8)))}
              </Body>
              <View style={{ width: t.size.calendarDot, height: t.size.calendarDot, borderRadius: t.radius.pill, marginTop: t.space.xxs, backgroundColor: marked.has(g.day) ? t.colors.accent : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const NONE: ReadonlySet<string> = new Set();
const noMarks = () => NONE;
