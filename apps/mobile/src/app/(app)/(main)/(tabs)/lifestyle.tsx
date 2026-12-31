import { DayTop } from '../../../../features/diet/DayTop';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { addDays } from '@swole/shared';
import { useQuery } from '../../../../data/query';
import { useLiveMarksOf } from '../../../../data/useMarks';
import { quiet, takeBackWater, undoableAll } from '../../../../features/diet/actions';
import { followAutoStacks } from '../../../../features/diet/autoStacks';
import { atOnDay } from '../../../../features/diet/days';
import { FoodCard, type WaterStep } from '../../../../features/diet/FoodCard';
import { cupText } from '../../../../features/diet/format';
import { useLifestyleSettings, useShownFood } from '../../../../features/diet/hooks';
import { measurementDue } from '../../../../features/body/rounds';
import { useLastMeasurementDay } from '../../../../features/body/hooks';
import { BodyCard, SleepCard, StepsLine } from '../../../../features/lifestyle/cards';
import { HealthDataGate } from '../../../../features/lifestyle/HealthDataGate';
import { nightsOf } from '../../../../features/sleep/types';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useAggregate, useLocal } from '../../../../data/hooks';
import { HEALTH_LINK_TABLE, readLink } from '../../../../features/health/link';
import { healthStore } from '../../../../features/health/service';
import { LiveRow } from '../../../../ui/AgentEdit';
import { TabScreen } from '../../../../ui/TabScreen';
import { Skeleton } from '../../../../ui/Skeleton';
import { TileGrid } from '../../../../ui/TileGrid';
import { useUserScope } from '../../../../user/UserScope';

/**
 * One place for a day (lifestyle X-2, 2.10): food against target, last night's sleep, latest weight
 * and trend, steps. Arrows and a calendar move between days. Everything reads the phone's mirror (X-1: today shows at once from local data), and
 * an agent's change over MCP lands and glows on the card it touches (X-5).
 */
export default function Lifestyle() {
  const t = useTheme();
  return (
    <TabScreen tab="lifestyle">
      {/* First use asks for the health-data consent (DPDP); the day shows once it is given. */}
      <HealthDataGate without={<View style={{ marginTop: t.space.lg }}><TileGrid tiles={[{ key: 'measure', glyph: 'ruler', title: 'Weight and height', onPress: () => router.push('/body/measure') }, { key: 'trend', glyph: 'tab.progress', title: 'Weight trend', onPress: () => router.push('/body') }]} /></View>}>
        <LifestyleDay />
      </HealthDataGate>
    </TabScreen>
  );
}

function LifestyleDay() {
  const t = useTheme();
  const { engine, marks } = useUserScope();
  const { units: resolved } = useProfile();
  const { day, units, hide, food, plans } = useShownFood();
  const settings = useLifestyleSettings();
  const sleep = useQuery(engine, 'list_sleep', { fromDay: day, toDay: day }).data;
  const body = useQuery(engine, 'list_body', { fromDay: addDays(day, -27), toDay: day }).data;
  const checkin = useAggregate(engine, 'sleep_checkin', { day }, ['sleep_checkins', 'sleep_checkin_tags']);
  const lastTape = useLastMeasurementDay();
  const agent = useLiveMarksOf(marks, 'food_entries', food?.entries.map((e) => e.id) ?? []);
  const sleepAgent = useLiveMarksOf(marks, 'sleep_sessions', nightsOf(sleep).map((n) => n.id));
  const bodyAgent = useLiveMarksOf(marks, 'body_measurements', body?.weighIns.map((w) => w.id) ?? []);
  useEffect(() => followAutoStacks(engine, day), [engine, day]);
  // Steps come only from the health store: with none linked, the line offers to link it.
  const linked = useLocal(engine, [HEALTH_LINK_TABLE], () => !!readLink(engine));
  const linkSteps = !linked && healthStore() ? () => router.push('/profile/health') : undefined;
  const water = (what: WaterStep) => {
    if (!food) return;
    if (what === 'bottle') void quiet(engine, 'log_water', { bottles: 1, at: atOnDay(day, engine.now()) });
    else if (what === 'glass') void quiet(engine, 'log_water', { glasses: 1, at: atOnDay(day, engine.now()) });
    else void takeBackWater(engine, food.water, units);
  };
  return (
    <View style={{ gap: t.space.md }}>
      <DayTop day={day} plans={plans} units={units} hide={hide} />
      <AgentAdding root="food_entries" thing="food" />
      <AgentAdding root="sleep_sessions" thing="a night of sleep" />
      <AgentAdding root="body_measurements" thing="a measurement" />
      {food ? (
        <LiveRow editing={agent.editing} shown={agent.shown} radius={t.radius.lg}>
          <FoodCard
            day={food}
            units={units}
            hide={hide}
            glassM3={settings?.glassM3 ?? null}
            bottleM3={settings?.bottleM3 ?? null}
            onOpen={() => router.push('/diet/day')}
            onLog={() => router.push('/diet/log')}
            onWater={water}
            onSizes={() => router.push('/diet/cups')}
            onGlass={(glassM3) => void undoableAll(engine, [{ name: 'update_lifestyle_settings', input: { glassM3 } }, { name: 'log_water', input: { glasses: 1, at: atOnDay(day, engine.now()) } }], `Logged ${cupText(glassM3, units)}`)}
          />
        </LiveRow>
      ) : (
        <Skeleton width="100%" height={t.size.skeleton.foodCard} />
      )}
      {sleep !== null ? (
        <LiveRow editing={sleepAgent.editing} shown={sleepAgent.shown} radius={t.radius.lg}>
          <SleepCard sleep={sleep} checkedIn={!!checkin} onOpen={() => router.push('/sleep/day')} onCheckIn={() => router.push('/sleep/checkin')} onLog={() => router.push('/sleep/log')} />
        </LiveRow>
      ) : (
        <Skeleton width="100%" height={t.size.skeleton.card} />
      )}
      {body !== null ? (
        <LiveRow editing={bodyAgent.editing} shown={bodyAgent.shown} radius={t.radius.lg}>
          <BodyCard
          body={body}
          units={resolved}
          hide={hide}
          due={measurementDue(settings?.measurementCadenceDays ?? null, lastTape, day)}
          onOpen={() => router.push('/body')}
          onWeighIn={() => router.push('/body/weigh')}
          />
        </LiveRow>
      ) : (
        <Skeleton width="100%" height={t.size.skeleton.card} />
      )}
      <StepsLine steps={food?.steps ?? null} target={settings?.stepTarget ?? null} onLink={linkSteps} onOpen={() => router.push('/diet/steps')} />
    </View>
  );
}
