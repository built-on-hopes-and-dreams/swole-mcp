import { useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { PeriodHeader } from '../../ui/PeriodHeader';
import { addMonths, monthGrid, monthOf, monthTitle, type MonthKey } from './month';
import { MonthDays } from './MonthDays';

/**
 * A month of days to pick one from, with arrows to the months beside it: what every day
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
  return (
    <View style={{ gap: t.space.md }}>
      <PeriodHeader
        title={monthTitle(month, today.slice(0, 4))}
        back={{ label: 'Month before', disabled: !!min && month <= monthOf(min), onPress: () => setMonth(addMonths(month, -1)) }}
        next={{ label: 'Month after', disabled: !!max && month >= monthOf(max), onPress: () => setMonth(addMonths(month, 1)) }}
      />
      <MonthDays
        month={month}
        today={today}
        selected={day}
        onSelect={onPick}
        lookOf={(d) => ({
          off: (!!max && d > max) || (!!min && d < min),
          marks: marked.has(d) ? () => <View style={{ width: t.size.calendarDot, height: t.size.calendarDot, borderRadius: t.radius.pill, backgroundColor: t.colors.accent }} /> : undefined,
          says: marked.has(d) ? markLabel : undefined,
        })}
      />
    </View>
  );
}

const NONE: ReadonlySet<string> = new Set();
const noMarks = () => NONE;
