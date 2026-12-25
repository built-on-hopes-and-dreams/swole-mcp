import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { contrastRatio, mixColor, type DateKey } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { useMonthMarks, useMonthWorkouts } from './hooks';
import { marksText, type DayMarks } from './marks';
import { dayTitle, effortOf, monthGrid, monthTotals, trainingDays, type MonthKey } from './month';

/** Steps of fill a trained day can take, from a light day to the page's busiest. */
const EFFORT_STEPS = 4;
/** Dots under a day's number, one per workout, up to this many. */
const MAX_DOTS = 3;
const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * One month's page of Home's calendar (ADR 0041): each day filled as hard as it was worked, a dot per
 * workout, and under them the day's lifestyle marks (lifestyle X-4), with their key under the month.
 */
export function MonthPage({ month, tz, today, selected, onSelect }: { month: MonthKey; tz: string; today: DateKey; selected: DateKey; onSelect: (d: DateKey) => void }) {
  const t = useTheme();
  const workouts = useMonthWorkouts(month, tz);
  const days = useMemo(() => trainingDays(workouts, tz), [workouts, tz]);
  const marks = useMonthMarks(month);
  const totals = monthTotals(days, month);
  return (
    <View style={{ gap: t.space.xs }}>
      <Label>{totals.workouts === 0 ? 'No workouts this month' : `${totals.workouts} ${totals.workouts === 1 ? 'workout' : 'workouts'} on ${totals.days} ${totals.days === 1 ? 'day' : 'days'}`}</Label>
      <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAY_INITIALS.map((d, i) => (
          <Label key={i} style={{ flex: 1, textAlign: 'center' }}>
            {d}
          </Label>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {monthGrid(month).map(({ day, inMonth }) => (
          <DayCell
            key={day}
            day={day}
            inMonth={inMonth}
            future={day > today}
            today={day === today}
            selected={day === selected}
            workouts={days.get(day)?.workouts.length ?? 0}
            effort={effortOf(days.get(day), totals.busiest, EFFORT_STEPS)}
            marks={marks.get(day)}
            onPress={() => onSelect(day)}
          />
        ))}
      </View>
      <MarksKey />
    </View>
  );
}

function DayCell({
  day,
  inMonth,
  future,
  today,
  selected,
  workouts,
  effort,
  marks,
  onPress,
}: {
  day: DateKey;
  inMonth: boolean;
  future: boolean;
  today: boolean;
  selected: boolean;
  workouts: number;
  effort: number;
  marks: DayMarks | undefined;
  onPress: () => void;
}) {
  const t = useTheme();
  // The fill runs from the surface to the full accent; its text takes whichever ink reads better on it.
  const fill = effort > 0 ? mixColor(t.colors.surface, t.colors.accent, effort) : 'transparent';
  const ink = effort > 0 && contrastRatio(t.colors.onAccent, fill) > contrastRatio(t.colors.ink, fill) ? t.colors.onAccent : t.colors.ink;
  const n = Number(day.slice(8));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: future }}
      accessibilityLabel={[`${today ? 'Today, ' : ''}${dayTitle(day)}`, workouts === 0 ? 'no workout' : `${workouts} ${workouts === 1 ? 'workout' : 'workouts'}`, marksText(marks)].filter(Boolean).join(', ')}
      disabled={future}
      onPress={onPress}
      // A seventh of the row, as tall as it is wide.
      style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: t.space.xs / 2 }}
    >
      {({ pressed }) => (
        <View
          style={{
            flex: 1,
            borderRadius: t.radius.sm,
            backgroundColor: pressed && effort === 0 ? t.colors.raised : fill,
            borderWidth: t.effects.stroke,
            borderColor: selected ? t.colors.ink : today ? t.colors.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
            gap: t.space.xs / 2,
            opacity: inMonth ? 1 : 0.4,
          }}
        >
          <Body weight={today || effort > 0 ? '700' : '400'} style={{ color: effort > 0 ? ink : today ? t.colors.accent : future ? t.colors.inkMuted : t.colors.ink }}>
            {String(n)}
          </Body>
          {workouts > 0 ? (
            <View style={{ flexDirection: 'row', gap: t.space.xs / 2 }}>
              {Array.from({ length: Math.min(workouts, MAX_DOTS) }, (_, i) => (
                <View key={i} style={{ width: t.space.xs, height: t.space.xs, borderRadius: t.space.xs / 2, backgroundColor: ink }} />
              ))}
            </View>
          ) : null}
          {marks ? <Marks marks={marks} color={ink} /> : null}
        </View>
      )}
    </Pressable>
  );
}

/**
 * A day's lifestyle marks (lifestyle X-4): three fixed slots under the workout dots, so each reads by
 * its place and shape: food (a square, filled once the day is complete, outlined while only logged),
 * sleep (a dot), weigh-in (a dash). Drawn in the cell's own ink, so they read on any fill.
 */
function Marks({ marks, color }: { marks: DayMarks; color: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xxs }}>
      <Mark of="food" on={!!marks.food} filled={marks.food === 'complete'} color={color} />
      <Mark of="sleep" on={marks.sleep} color={color} />
      <Mark of="weighIn" on={marks.weighIn} color={color} />
    </View>
  );
}

/** One of the marks: a square, a dot or a dash; its place stays when it is off. */
function Mark({ of, on, filled = true, color, size }: { of: keyof DayMarks; on: boolean; filled?: boolean; color: string; size?: number }) {
  const t = useTheme();
  const s = size ?? t.space.xs;
  const shape = { food: { width: s, height: s }, sleep: { width: s, height: s, borderRadius: t.radius.pill }, weighIn: { width: s * 1.5, height: s / 2 } }[of];
  return <View style={{ ...shape, borderWidth: on && !filled ? t.effects.stroke : 0, borderColor: color, backgroundColor: on && filled ? color : 'transparent' }} />;
}

/** What the marks under a day mean, once under the month. */
function MarksKey() {
  const t = useTheme();
  const mark = (of: keyof DayMarks, label: string, filled = true) => (
    // Two and two, so each lines up under the one above.
    <View style={{ width: '50%', flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <View style={{ width: t.type.caption, alignItems: 'center' }}>
        <Mark of={of} on filled={filled} color={t.colors.ink} size={t.space.sm} />
      </View>
      <Label>{label}</Label>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space.xs, marginTop: t.space.xs }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {mark('food', 'Food day complete')}
      {mark('food', 'Food logged', false)}
      {mark('sleep', 'Sleep')}
      {mark('weighIn', 'Weigh-in')}
    </View>
  );
}
