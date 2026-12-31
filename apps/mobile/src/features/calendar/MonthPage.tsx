import { useMemo } from 'react';
import type { DateKey } from '@swole/shared';
import type { PlannedDay } from '../routines/hooks';
import { useMonthWorkouts } from './hooks';
import { trainingDays, type MonthKey } from './month';
import { MonthDays } from './MonthDays';

const NO_PLANS: ReadonlyMap<DateKey, readonly PlannedDay[]> = new Map();

/** One month's page of Home's calendar (ADR 0113): a green tick above each day with a workout done, an empty ring above one a routine plans a workout on. */
export function MonthPage({ month, tz, today, selected, onSelect, planned = NO_PLANS }: { month: MonthKey; tz: string; today: DateKey; selected: DateKey; onSelect: (d: DateKey) => void; planned?: ReadonlyMap<DateKey, readonly PlannedDay[]> }) {
  const workouts = useMonthWorkouts(month, tz);
  const days = useMemo(() => trainingDays(workouts, tz), [workouts, tz]);
  return (
    <MonthDays
      month={month}
      today={today}
      selected={selected}
      onSelect={onSelect}
      lookOf={(day) => {
        const done = days.get(day)?.length ?? 0;
        const plan = planned.get(day)?.some((p) => p.status === 'due' || p.status === 'upcoming') ?? false;
        return {
          mark: done ? 'done' : plan ? 'planned' : undefined,
          // Nothing to see on a day to come that has no plan.
          off: day > today && !plan,
          says: [done === 0 ? null : done === 1 ? 'workout done' : `${done} workouts done`, plan ? 'workout planned' : null].filter(Boolean).join(', '),
        };
      }}
    />
  );
}
