import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { DateKey, Routine, RoutineDay, RoutineOverview } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { NavList } from '../../ui/NavRow';
import { PeriodHeader } from '../../ui/PeriodHeader';
import { Heading } from '../../ui/Section';
import { MonthDays } from '../calendar/MonthDays';
import { addMonths, monthOf, monthTitle } from '../calendar/month';
import { PlannedRow } from './PlannedRow';
import { STATUS_TEXT, dayLabel, templateName } from './format';

/** A routine's days on a calendar (ADR 0098): done ticked, planned an empty ring, missed crossed. A tap on one shows its workout, which opens to be looked at or started. */
export function RoutineCalendar({ routine, overview: { days, next }, today, names }: { routine: Routine; overview: RoutineOverview; today: DateKey; names: ReadonlyMap<string, string> }) {
  const t = useTheme();
  const byDay = useMemo(() => {
    const out = new Map<DateKey, RoutineDay[]>();
    for (const d of days) out.set(d.date, [...(out.get(d.date) ?? []), d]);
    return out;
  }, [days]);
  const first = days[0]!.date;
  const last = days[days.length - 1]!.date;
  const start = next?.date ?? last;
  const [picked, setPicked] = useState<DateKey | null>(null);
  // The day picked, while it still has a workout; else what is next.
  const selected = picked && byDay.has(picked) ? picked : start;
  const [turned, setTurned] = useState<string | null>(null);
  const month = turned && turned >= monthOf(first) && turned <= monthOf(last) ? turned : monthOf(start);
  const title = monthTitle(month, today.slice(0, 4));
  return (
    <View style={{ gap: t.space.sm }}>
      <PeriodHeader
        title={title}
        back={{ label: 'Month before', disabled: month <= monthOf(first), onPress: () => setTurned(addMonths(month, -1)) }}
        next={{ label: 'Month after', disabled: month >= monthOf(last), onPress: () => setTurned(addMonths(month, 1)) }}
      />
      <Card>
        <MonthDays
          month={month}
          today={today}
          selected={selected}
          onSelect={setPicked}
          lookOf={(day) => {
            const has = byDay.get(day);
            if (!has) return { off: true };
            const is = (...s: RoutineDay['status'][]) => has.some((d) => s.includes(d.status));
            return {
              mark: is('done') ? 'done' : is('due', 'upcoming') ? 'planned' : 'missed',
              says: has.map((d) => `${templateName(names, d.templateId)}, ${STATUS_TEXT[d.status].toLowerCase()}`).join(', '),
            };
          }}
        />
      </Card>
      <Heading title={dayLabel(selected, today)} />
      <NavList>
        {byDay.get(selected)!.map((d, i) => (
          <PlannedRow key={i} name={templateName(names, d.templateId)} day={d} routineId={routine.id} />
        ))}
      </NavList>
    </View>
  );
}
