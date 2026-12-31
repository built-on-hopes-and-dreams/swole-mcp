import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { addDays, localIsoTime } from '@swole/shared';
import { quiet, undoable } from '../../../../features/diet/actions';
import { dayTitle, useShownDay } from '../../../../features/diet/days';
import { useHideNumbers, useLifestyleSettings } from '../../../../features/diet/hooks';
import { BodyFatPanel, MeasurementsPanel, TrendPanel, WeighInList } from '../../../../features/body/BodyParts';
import { measurementDue, roundSeries, type Series } from '../../../../features/body/rounds';
import { CycleMarks } from '../../../../features/body/CycleMarks';
import { BODY_RANGES, useBody, useCycleDays, useLastMeasurementDay, useLatestReadings, usePhaseStart } from '../../../../features/body/hooks';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { LifestyleReminder } from '../../../../features/notifications/LifestyleReminder';
import { usePhotos } from '../../../../features/photos/hooks';
import { useConsent } from '../../../../features/lifestyle/useConsent';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { SectionTitle } from '../../../../ui/SectionTitle';
import { Segmented } from '../../../../ui/Segmented';
import { TextButton } from '../../../../ui/TextButton';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { FormGroup } from '../../../../ui/FormGroup';
import { PageNote } from '../../../../ui/PageNote';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { useUserScope } from '../../../../user/UserScope';
import { useCardWidth } from '../../../../ui/page';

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
  const day = useShownDay();
  const hide = useHideNumbers();
  const settings = useLifestyleSettings();
  const [range, setRange] = useState<number>(BODY_RANGES[1].days);
  const [allWeighIns, setAllWeighIns] = useState(false);
  const from = addDays(day, -(range - 1));
  const body = useBody(day, range).data;
  const cycle = useCycleDays(from, day);
  const phase = usePhaseStart(day);
  const chartW = useCardWidth();
  const lastTape = useLastMeasurementDay();
  const series = useMemo(() => roundSeries((settings?.trackedMeasurements ?? []) as Series[], false), [settings?.trackedMeasurements]);
  const latest = useLatestReadings(series, day);
  const photos = usePhotos();
  // Weight needs no consent (ADR 0073). The rest is the health-data notice's: without it the page is about weight, and nothing on it would be refused.
  const consented = useConsent('health_data').current;
  const footer = <PrimaryButton label="Weigh in" onPress={() => router.push('/body/weigh')} />;
  return (
    <Screen title="Weight" footer={footer}>
      <PageNote>{dayTitle(day) === 'Today' ? undefined : `Up to ${dayTitle(day)}`}</PageNote>
      <View style={{ gap: t.space.xl }}>
        <Segmented label="Range" options={BODY_RANGES.map((r) => ({ value: r.days as number, label: r.label }))} value={range} onChange={setRange} />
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
              cycleDays={consented ? cycle.map((c) => c.day) : []}
              phase={consented ? phase : null}
              rateWindow={settings.rateWindowDays}
              onRateWindow={(d) => void quiet(engine, 'update_lifestyle_settings', { rateWindowDays: d })}
            />
            {body.weighIns.length ? (
              <WeighInList
                body={body}
                units={units}
                hide={hide}
                limit={allWeighIns ? body.weighIns.length : WEIGH_IN_ROWS}
                onOpen={(id) => router.push({ pathname: '/body/weigh', params: { id } })}
                onAll={() => setAllWeighIns(true)}
              />
            ) : null}
            {consented && settings.cycleMarkersEnabled ? <CycleMarks engine={engine} day={day} marks={cycle} /> : null}
            {consented ? (
              <View style={{ gap: t.space.md }}>
                <SectionTitle title="Body fat" action={<TextButton label="Log" accessibilityLabel="Log body fat" onPress={() => router.push('/body/fat')} />} />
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
              </View>
            ) : null}
            {consented ? (
              <View style={{ gap: t.space.md }}>
                <SectionTitle title="Measurements" action={<TextButton label="Measure" onPress={() => router.push('/body/measure')} />} />
                <MeasurementsPanel series={series} latest={latest} range={body.measurements} units={units} hide={hide} due={measurementDue(settings.measurementCadenceDays, lastTape, day)} onOpen={(id) => router.push({ pathname: '/body/weigh', params: { id } })} />
              </View>
            ) : null}
          </>
        ) : (
          <Skeleton width="100%" height={t.size.chart * 2} />
        )}
        {consented || photos.length ? (
          <NavList>
            <NavRow glyph="camera" title="Progress photos" value={photos[0] ? dayTitle(photos[0].day) : undefined} onPress={() => router.push('/body/photos')} />
            {consented ? <NavRow glyph="ruler" title="Sites and schedule" value={settings?.measurementCadenceDays ? `Every ${settings.measurementCadenceDays} days` : undefined} onPress={() => router.push('/body/sites')} /> : null}
          </NavList>
        ) : null}
        <FormGroup>
          <LifestyleReminder kind="weigh_in" />
        </FormGroup>
      </View>
    </Screen>
  );
}
