import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { addDays, localIsoTime } from '@swole/shared';
import { quiet, undoable } from '../../../../features/diet/actions';
import { dayTitle, useShownDay } from '../../../../features/diet/days';
import { useHideNumbers, useLifestyleSettings } from '../../../../features/diet/hooks';
import { BodyFatPanel, MeasurementsPanel, TrendPanel, WeighInList } from '../../../../features/body/BodyParts';
import { measurementDue, roundSeries, type Series } from '../../../../features/body/rounds';
import { CycleMarks } from '../../../../features/body/CycleMarks';
import { BODY_RANGES, useBody, useCycleDays, useLastMeasurementDay, useLatestReadings, usePhaseStart } from '../../../../features/body/hooks';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Kicker } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/** Weigh-ins shown under the chart before "All weigh-ins" (one screen). */
const WEIGH_IN_ROWS = 7;

/**
 * Body (lifestyle B-1…B-4, B-7, 2.7, 2.10): the weight trend with its weekly rate and range, the
 * change over the phase, cycle shading when on, body fat by method with lean and fat mass, the Navy
 * estimate, the latest tape measurements and progress photos. Live: what an agent logs over MCP lands
 * here and glows (X-5).
 */
export default function BodyScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const { units } = useProfile();
  const { width } = useWindowDimensions();
  const day = useShownDay();
  const hide = useHideNumbers();
  const settings = useLifestyleSettings();
  const [range, setRange] = useState<number>(BODY_RANGES[1].days);
  const [allWeighIns, setAllWeighIns] = useState(false);
  const from = addDays(day, -(range - 1));
  const body = useBody(day, range).data;
  const cycle = useCycleDays(from, day);
  const phase = usePhaseStart(day);
  const chartW = width - t.space.lg * 2;
  const lastTape = useLastMeasurementDay();
  const series = useMemo(() => roundSeries((settings?.trackedMeasurements ?? []) as Series[], false), [settings?.trackedMeasurements]);
  const latest = useLatestReadings(series, day);
  const footer = <PrimaryButton label="Weigh in" onPress={() => router.push('/body/weigh')} />;
  return (
    <Screen footer={footer}>
      <PageHeader eyebrow="Body" title="Weight" sub={dayTitle(day) === 'Today' ? undefined : `Up to ${dayTitle(day)}`} />
      <View style={{ gap: t.space.xl }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Range">
          {BODY_RANGES.map((r) => (
            <Chip key={r.days} label={r.label} active={range === r.days} onPress={() => setRange(r.days)} />
          ))}
        </View>
        <AgentAdding root="body_measurements" thing="a measurement" />
        {body && settings ? (
          <>
            <TrendPanel
              body={body}
              units={units}
              hide={hide}
              width={chartW}
              from={from}
              to={day}
              cycleDays={cycle.map((c) => c.day)}
              phase={phase}
              rateWindow={settings.rateWindowDays}
              onRateWindow={(d) => void quiet(engine, 'update_lifestyle_settings', { rateWindowDays: d })}
            />
            <WeighInList body={body} units={units} hide={hide} limit={allWeighIns ? body.weighIns.length : WEIGH_IN_ROWS} onOpen={(id) => router.push({ pathname: '/body/weigh', params: { id } })} />
            {body.weighIns.length > WEIGH_IN_ROWS && !allWeighIns ? <Chip label={`All ${body.weighIns.length} weigh-ins`} onPress={() => setAllWeighIns(true)} /> : null}
            {settings.cycleMarkersEnabled ? <CycleMarks engine={engine} day={day} marks={cycle} /> : null}
            <View style={{ gap: t.space.md }}>
              <Kicker>Body fat</Kicker>
              <AgentAdding root="body_fat_readings" thing="a body-fat reading" />
              <BodyFatPanel
                body={body}
                units={units}
                hide={hide}
                width={chartW}
                from={from}
                to={day}
                onOpen={(id) => router.push({ pathname: '/body/fat', params: { id } })}
                onSaveEstimate={(fraction) => void undoable(engine, 'log_body_fat', { fraction, method: 'navy', at: localIsoTime(engine.now()), note: '' }, 'Saved the Navy estimate')}
              />
              <Chip label="Log body fat" glyph="plus" onPress={() => router.push('/body/fat')} />
            </View>
            <View style={{ gap: t.space.md }}>
              <Kicker>Measurements</Kicker>
              <MeasurementsPanel series={series} latest={latest} units={units} hide={hide} due={measurementDue(settings.measurementCadenceDays, lastTape, day)} onOpen={(id) => router.push({ pathname: '/body/weigh', params: { id } })} />
              <Chip label="Measure" glyph="plus" onPress={() => router.push('/body/measure')} />
            </View>
          </>
        ) : (
          <Skeleton width="100%" height={t.size.chart * 2} />
        )}
        <NavList>
          <NavRow glyph="camera" title="Progress photos" onPress={() => router.push('/body/photos')} />
        </NavList>
      </View>
    </Screen>
  );
}
