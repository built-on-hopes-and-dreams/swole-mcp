import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { bestMedal, recordAchievements, dateKeyAt, muscleStimulus, stimulusByGroup, type DateKey, type Workout } from '@swole/shared';
import { useStatBasis } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { deviceTimeZone } from '../routines/form';
import { statContextOf, headlineOf, lengthOf, workoutStats } from '../workout/format';
import { AgentAdding } from '../live/AgentAdding';
import { WaitingToSync } from '../sync/CouldntSync';
import { AgentRow } from '../live/AgentRow';
import { clockText } from '../lifestyle/time';
import { useClock } from '../../lib/clock';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { FormGroup, GroupRow } from '../../ui/FormGroup';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { NavList, NavRow } from '../../ui/NavRow';
import { Heading } from '../../ui/Section';
import { PeriodHeader } from '../../ui/PeriodHeader';
import { Body } from '../../ui/Text';
import { pickDay } from '../diet/days';
import { Chip } from '../../ui/Chip';
import { ChipWrap } from '../../ui/ChipWrap';
import { templateName } from '../routines/format';
import { usePlannedDays, type PlannedDay } from '../routines/hooks';
import { PlannedRow } from '../routines/PlannedRow';
import { useTemplateNames } from '../templates/hooks';
import { useFirstWorkoutStart, useMonthMarks, useMonthWorkouts } from './hooks';
import { MonthPage } from './MonthPage';
import { addMonths, dayTitle, monthOf, monthTitle, trainingDays, type MonthKey } from './month';

/**
 * Home's month of training (ADR 0041). Each day is filled in the accent as hard as it was worked
 * (its done sets against the page's busiest day), and outlined where a routine plans a workout. The arrows step back
 * to the first month with a workout in it or planned, and forward to the last planned one; the month doesn't scroll sideways, so a sideways swipe on it changes the
 * tab. Tap a day to see what was done on it or is planned for it underneath: each workout's name, when and how long, its
 * headline number and the muscles it worked most; tap one to open it. Everything reads the local
 * db, so a workout an agent logs or changes through MCP shows as it syncs.
 */
export function TrainingCalendar() {
  const t = useTheme();
  const tz = useMemo(() => deviceTimeZone(), []);
  const today = dateKeyAt(Date.now(), tz);
  const thisMonth = monthOf(today);
  const first = useFirstWorkoutStart();
  const [picked, setShown] = useState<MonthKey>(thisMonth);
  const planned = usePlannedDays();
  // Back to the first workout, or the first one planned.
  const firstMonth = monthOf([...planned.keys(), first ? dateKeyAt(Date.parse(first), tz) : today].reduce((a, b) => (b < a ? b : a), today));
  // Forward as far as something is planned. Never past that, nor before the first month with something in it (an agent may change either while it shows).
  const lastPlanned = [...planned].reduce((last, [day, list]) => (day > last && list.some((p) => p.status === 'upcoming') ? day : last), today);
  const lastMonth = monthOf(lastPlanned);
  const shown = picked > lastMonth ? lastMonth : picked < firstMonth ? firstMonth : picked;
  const [selected, setSelected] = useState<DateKey>(today);

  return (
    <View style={{ gap: t.space.md }}>
      <PeriodHeader
        title={monthTitle(shown, today.slice(0, 4))}
        extra={<WaitingToSync />}
        back={{ label: 'Month before', disabled: shown <= firstMonth, onPress: () => setShown(addMonths(shown, -1)) }}
        next={{ label: 'Month after', disabled: shown >= lastMonth, onPress: () => setShown(addMonths(shown, 1)) }}
      />
      <Card>
        <MonthPage month={shown} tz={tz} today={today} selected={selected} onSelect={setSelected} planned={planned} />
      </Card>
      <AgentAdding root="workouts" thing="a workout" />
      <DayPlan day={selected} tz={tz} today={today} planned={planned.get(selected) ?? NOTHING} />
    </View>
  );
}

const NOTHING: readonly PlannedDay[] = [];

/** Food and sleep show the day Lifestyle is on, so it goes there first. */
const openDay = (path: '/diet/day' | '/sleep/day', day: DateKey) => {
  pickDay(day);
  router.push(path);
};

/** The chosen day: what was done on it, what a routine plans or planned for it, and what else was logged. A tap opens each. */
function DayPlan({ day, tz, today, planned }: { day: DateKey; tz: string; today: DateKey; planned: readonly PlannedDay[] }) {
  const t = useTheme();
  const workouts = useMonthWorkouts(monthOf(day), tz);
  const done = useMemo(() => trainingDays(workouts, tz).get(day)?.workouts ?? [], [workouts, tz, day]);
  const names = useTemplateNames();
  const marks = useMonthMarks(monthOf(day)).get(day);
  return (
    <View style={{ gap: t.space.sm }}>
      <Heading title={day === today ? `Today, ${dayTitle(day)}` : dayTitle(day)} />
      {done.length + planned.length === 0 ? (
        <FormGroup>
          <GroupRow>
            <Body tone="muted">{day === today ? 'Nothing logged yet today.' : 'No workout this day.'}</Body>
          </GroupRow>
        </FormGroup>
      ) : (
        <NavList>
          {done.map((w) => (
            <AgentRow key={w.id} root="workouts" id={w.id}>
              <DayWorkout workout={w} />
            </AgentRow>
          ))}
          {planned.map((p, i) => (
            <AgentRow key={`${p.routine.id}-${i}`} root="routines" id={p.routine.id}>
              <PlannedRow name={templateName(names, p.templateId)} day={p} routineId={p.routine.id} of={p.routine.name} />
            </AgentRow>
          ))}
        </NavList>
      )}
      {marks ? (
        <ChipWrap label="Also logged">
          {marks.food ? <Chip glyph="food" label={marks.food === 'complete' ? 'Food day complete' : 'Food logged'} onPress={() => openDay('/diet/day', day)} /> : null}
          {marks.sleep ? <Chip glyph="sleep" label="Sleep" onPress={() => openDay('/sleep/day', day)} /> : null}
          {marks.weighIn ? <Chip glyph="scale" label="Weigh-in" onPress={() => router.push('/body')} /> : null}
        </ChipWrap>
      ) : null}
    </View>
  );
}

function DayWorkout({ workout: w }: { workout: Workout }) {
  const clock = useClock();
  const t = useTheme();
  const { profile, units } = useProfile();
  const basis = useStatBasis();
  const ctx = statContextOf(basis, profile.bodyMassKg)(w);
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
    <NavRow
      badge="dumbbell"
      title={w.name}
      detail={[`${time} · ${lengthOf(w)} · ${headline}`, groups.join(' · ')].filter(Boolean).join('\n')}
      accessory={medal ? <Medal rank={medal} size={t.type.kickerGlyph} count={prs} /> : null}
      accessoryLabel={medal ? `${prs} ${prs === 1 ? 'PR' : 'PRs'}, best ${MEDAL_NAMES[medal].toLowerCase()}` : undefined}
      onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: w.id } })}
    />
  );
}
