import { useMemo } from 'react';
import { View } from 'react-native';
import type { DateKey, GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Label } from '../../ui/Text';
import type { PlannedDay } from '../routines/hooks';
import { useMonthMarks, useMonthWorkouts } from './hooks';
import { marksText, type DayMarks } from './marks';
import { effortOf, monthTotals, trainingDays, type MonthKey } from './month';
import { KeyItem, MonthDays, MonthKeyRow } from './MonthDays';

/** Steps of fill a trained day can take, from a light day to the page's busiest. */
const EFFORT_STEPS = 4;

/** What else a day holds (lifestyle X-4), each by the icon it has everywhere in the app, always in this order. */
const MARKS: readonly { of: keyof DayMarks; glyph: GlyphSlot; label: string }[] = [
  { of: 'food', glyph: 'food', label: 'Food' },
  { of: 'sleep', glyph: 'sleep', label: 'Sleep' },
  { of: 'weighIn', glyph: 'scale', label: 'Weigh-in' },
];
const NO_PLANS: ReadonlyMap<DateKey, readonly PlannedDay[]> = new Map();

/**
 * One month's page of Home's calendar (ADR 0041): each day filled as hard as it was worked, a dashed outline where a
 * routine plans a workout, and under the number what else was logged, with their key under the month.
 */
export function MonthPage({ month, tz, today, selected, onSelect, planned = NO_PLANS }: { month: MonthKey; tz: string; today: DateKey; selected: DateKey; onSelect: (d: DateKey) => void; planned?: ReadonlyMap<DateKey, readonly PlannedDay[]> }) {
  const t = useTheme();
  const workouts = useMonthWorkouts(month, tz);
  const days = useMemo(() => trainingDays(workouts, tz), [workouts, tz]);
  const marks = useMonthMarks(month);
  const totals = monthTotals(days, month);
  return (
    <View style={{ gap: t.space.xs }}>
      <Label>{totals.workouts === 0 ? 'No workouts this month' : `${totals.workouts} ${totals.workouts === 1 ? 'workout' : 'workouts'} on ${totals.days} ${totals.days === 1 ? 'day' : 'days'}`}</Label>
      <MonthDays
        month={month}
        today={today}
        selected={selected}
        onSelect={onSelect}
        lookOf={(day) => {
          const done = days.get(day)?.workouts.length ?? 0;
          const plan = planned.get(day)?.some((p) => p.status === 'due' || p.status === 'upcoming') ?? false;
          const m = marks.get(day);
          return {
            fill: effortOf(days.get(day), totals.busiest, EFFORT_STEPS),
            ring: plan,
            // Nothing to see on a day to come that has no plan.
            off: day > today && !plan,
            marks: m ? (color, room) => <Marks marks={m} color={color} room={room} /> : undefined,
            says: [done === 0 ? 'no workout' : `${done} ${done === 1 ? 'workout' : 'workouts'}`, plan ? 'workout planned' : null, marksText(m)].filter(Boolean).join(', '),
          };
        }}
      />
      <MonthKeyRow>
        <KeyItem look={{ fill: 1 }} label="Trained" />
        <KeyItem look={{ ring: true }} label="Planned" />
        {MARKS.map(({ of, glyph, label }) => (
          <KeyItem key={of} mark={<Glyph name={glyph} size={t.type.caption} color={t.colors.ink} />} label={label} />
        ))}
      </MonthKeyRow>
    </View>
  );
}

/** A day's lifestyle marks under its number, only the ones it has. */
function Marks({ marks, color, room }: { marks: DayMarks; color: string; room: number }) {
  const t = useTheme();
  // All three stand inside the day, whatever its width.
  const size = Math.min(t.size.dayMark, (room - (MARKS.length - 1) * t.space.xxs) / MARKS.length);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xxs }}>
      {MARKS.filter(({ of }) => marks[of]).map(({ of, glyph }) => (
        <Glyph key={of} name={glyph} size={size} color={color} />
      ))}
    </View>
  );
}
