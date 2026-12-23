import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { bestMedal, recordAchievements, dateKeyAt, muscleStimulus, stimulusByGroup, type DateKey, type Workout } from '@swole/shared';
import { useExerciseFacts } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { deviceTimeZone } from '../routines/form';
import { headlineOf, lengthOf, workoutStats } from '../workout/format';
import { AgentAdding } from '../live/AgentAdding';
import { WaitingToSync } from '../sync/CouldntSync';
import { AgentRow } from '../live/AgentRow';
import { clockText } from '../lifestyle/time';
import { useClock } from '../../lib/clock';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { IconButton } from '../../ui/IconButton';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { Body, Display, Kicker, Label } from '../../ui/Text';
import { useFirstWorkoutStart, useMonthWorkouts } from './hooks';
import { MonthPage } from './MonthPage';
import { addMonths, dayTitle, monthOf, monthTitle, trainingDays, type MonthKey } from './month';

/**
 * Home's month of training (ADR 0041). Each day is filled in the accent as hard as it was worked
 * (its done sets against the page's busiest day), with a dot per workout. The arrows step back a
 * month and forward again; the month doesn't scroll sideways, so a sideways swipe on it changes the
 * tab. Tap a day to see what was done on it underneath: each workout's name, when and how long, its
 * headline number and the muscles it worked most; tap one to open it. Everything reads the local
 * db, so a workout an agent logs or changes through MCP shows as it syncs.
 */
export function TrainingCalendar() {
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
        <WaitingToSync />
        <IconButton glyph="arrow.back" size={16} accessibilityLabel="Month before" disabled={shown <= firstMonth} onPress={() => setShown(addMonths(shown, -1))} />
        <IconButton glyph="arrow.forward" size={16} accessibilityLabel="Month after" disabled={shown >= thisMonth} onPress={() => setShown(addMonths(shown, 1))} />
      </View>
      <MonthPage month={shown} tz={tz} today={today} selected={selected} onSelect={setSelected} />
      <AgentAdding root="workouts" thing="a workout" />
      <DayWorkouts day={selected} tz={tz} today={today} />
    </View>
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
          <AgentRow key={w.id} root="workouts" id={w.id} radius={t.radius.md}>
            <DayWorkout workout={w} />
          </AgentRow>
        ))
      )}
    </View>
  );
}

function DayWorkout({ workout: w }: { workout: Workout }) {
  const clock = useClock();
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
  const started = new Date(w.startedAt);
  const time = clock(clockText(started.getHours() * 60 + started.getMinutes()));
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
