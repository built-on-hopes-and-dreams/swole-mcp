import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import {
  bestMedal,
  recordAchievements,
  contrastRatio,
  dateKeyAt,
  mixColor,
  muscleStimulus,
  stimulusByGroup,
  type DateKey,
  type Workout,
} from '@swole/shared';
import { useExerciseFacts } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { deviceTimeZone } from '../routines/form';
import { headlineOf, lengthOf, workoutStats } from '../workout/format';
import { AgentAdding } from '../live/AgentAdding';
import { AgentRow } from '../live/AgentRow';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { IconButton } from '../../ui/IconButton';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { Body, Display, Kicker, Label } from '../../ui/Text';
import { useFirstWorkoutStart, useMonthWorkouts } from './hooks';
import { addMonths, dayTitle, effortOf, monthGrid, monthOf, monthTitle, monthTotals, trainingDays, type MonthKey } from './month';

/** Steps of fill a trained day can take, from a light day to the page's busiest. */
const EFFORT_STEPS = 4;
/** Dots under a day's number, one per workout, up to this many. */
const MAX_DOTS = 3;
const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * Home's month of training (ADR 0041). Each day is filled in the accent as hard as it was worked
 * (its done sets against the page's busiest day), with a dot per workout. The arrows step back a
 * month and forward again; the month doesn't scroll sideways, so a sideways swipe on it changes the
 * tab. Tap a day to see what was done on it underneath: each workout's name, when and how long, its
 * headline number and the muscles it worked most; tap one to open it. Everything reads the local
 * db, so a workout an agent logs or changes through MCP shows as it syncs.
 */
export function TrainingCalendar({ pendingSync }: { pendingSync: number }) {
  const t = useTheme();
  const tz = useMemo(() => deviceTimeZone(), []);
  const today = dateKeyAt(Date.now(), tz);
  const thisMonth = monthOf(today);
  const first = useFirstWorkoutStart();
  const firstMonth = first ? monthOf(dateKeyAt(Date.parse(first), tz)) : thisMonth;
  const [picked, setShown] = useState<MonthKey>(thisMonth);
  // Never past this month, nor before the first workout's (an agent may delete it while it shows).
  const shown = picked > thisMonth ? thisMonth : picked < firstMonth && firstMonth <= thisMonth ? firstMonth : picked;
  const [selected, setSelected] = useState<DateKey>(today);

  return (
    <View style={{ gap: t.space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Glyph name="calendar" size={t.type.kickerGlyph} color={t.colors.accent} />
        <Kicker style={{ flex: 1 }} numberOfLines={1}>
          {monthTitle(shown, today.slice(0, 4))}
        </Kicker>
        {pendingSync > 0 ? <Label>{`${pendingSync} waiting to sync`}</Label> : null}
        <IconButton glyph="arrow.back" size={16} accessibilityLabel="Month before" disabled={shown <= firstMonth} onPress={() => setShown(addMonths(shown, -1))} />
        <IconButton glyph="arrow.forward" size={16} accessibilityLabel="Month after" disabled={shown >= thisMonth} onPress={() => setShown(addMonths(shown, 1))} />
      </View>
      <MonthPage month={shown} tz={tz} today={today} selected={selected} onSelect={setSelected} />
      <AgentAdding entity="workout" thing="a workout" />
      <DayWorkouts day={selected} tz={tz} today={today} />
    </View>
  );
}

function MonthPage({ month, tz, today, selected, onSelect }: { month: MonthKey; tz: string; today: DateKey; selected: DateKey; onSelect: (d: DateKey) => void }) {
  const t = useTheme();
  const workouts = useMonthWorkouts(month, tz);
  const days = useMemo(() => trainingDays(workouts, tz), [workouts, tz]);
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
            onPress={() => onSelect(day)}
          />
        ))}
      </View>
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
  onPress,
}: {
  day: DateKey;
  inMonth: boolean;
  future: boolean;
  today: boolean;
  selected: boolean;
  workouts: number;
  effort: number;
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
      accessibilityLabel={`${today ? 'Today, ' : ''}${dayTitle(day)}, ${workouts === 0 ? 'no workout' : `${workouts} ${workouts === 1 ? 'workout' : 'workouts'}`}`}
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
        </View>
      )}
    </Pressable>
  );
}

/** What was done on the chosen day: each workout as a card that opens it. */
function DayWorkouts({ day, tz, today }: { day: DateKey; tz: string; today: DateKey }) {
  const t = useTheme();
  const workouts = useMonthWorkouts(monthOf(day), tz);
  const done = useMemo(() => trainingDays(workouts, tz).get(day)?.workouts ?? [], [workouts, tz, day]);
  return (
    <View style={{ gap: t.space.sm }}>
      <Display size={t.type.stat}>{day === today ? `Today · ${dayTitle(day)}` : dayTitle(day)}</Display>
      {done.length === 0 ? (
        <Body tone="muted">{day === today ? 'Nothing logged yet today.' : 'No workout this day.'}</Body>
      ) : (
        done.map((w) => (
          <AgentRow key={w.id} entity="workout" id={w.id} radius={t.radius.md}>
            <DayWorkout workout={w} />
          </AgentRow>
        ))
      )}
    </View>
  );
}

function DayWorkout({ workout: w }: { workout: Workout }) {
  const t = useTheme();
  const { profile, units } = useProfile();
  const facts = useExerciseFacts();
  const ctx = { facts, bodyMassKg: w.bodyMassKg ?? profile.bodyMassKg };
  const head = headlineOf(workoutStats(w, ctx, units));
  const groups = stimulusByGroup(muscleStimulus(w, ctx))
    .slice(0, 3)
    .map((g) => g.label);
  // Its PRs (ADR 0024), as on a row of the workout list: the best medal and how many hold one.
  const medal = bestMedal(w.records);
  const prs = medal ? recordAchievements(w.records).length : 0;
  // The phone's own clock, 12- or 24-hour.
  const time = new Date(w.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const headline = head.id === 'sets' ? `${head.text} sets` : head.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        w.name,
        `${time}, ${lengthOf(w)}`,
        headline,
        groups.length ? `worked ${groups.join(', ')}` : null,
        medal ? `${prs} ${prs === 1 ? 'PR' : 'PRs'}, best ${MEDAL_NAMES[medal].toLowerCase()}` : null,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id } })}
      style={({ pressed }) => ({
        backgroundColor: pressed ? t.colors.raised : t.colors.surface,
        borderRadius: t.radius.md,
        borderWidth: t.effects.stroke,
        borderColor: t.colors.line,
        padding: t.space.md,
        gap: t.space.xs,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <Body weight="700" numberOfLines={1} style={{ flex: 1 }}>
          {w.name}
        </Body>
        {medal ? <Medal rank={medal} size={t.type.kickerGlyph} count={prs} /> : null}
        <Glyph name="arrow.forward" size={t.type.kickerGlyph} color={t.colors.inkMuted} />
      </View>
      <Label numberOfLines={1}>{`${time} · ${lengthOf(w)} · ${headline}`}</Label>
      {groups.length ? (
        <Label tone="accent" numberOfLines={1}>
          {groups.join(' · ')}
        </Label>
      ) : null}
    </Pressable>
  );
}
