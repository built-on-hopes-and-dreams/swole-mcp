import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { UNITS, measurementUnit } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, dayTitle, useShownDay } from '../../../../features/diet/days';
import { useHideNumbers, useLifestyleSettings } from '../../../../features/diet/hooks';
import { measurementText, seriesKey, siteLabel } from '../../../../features/body/format';
import { dayOfAt, useLatestReadings } from '../../../../features/body/hooks';
import { roundSeries, tracksBothSides, type Series } from '../../../../features/body/rounds';
import { useConsent } from '../../../../features/lifestyle/useConsent';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useProfile } from '../../../../features/profile/data';
import { SiteArt, useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Label } from '../../../../ui/Text';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Measurements (lifestyle B-2, 2.10): one round of weight, height and the tracked sites, each with its
 * picture of where it is taken, the keypad (next moves down the list, so 8 sites take under 90 s) and the previous
 * value; "both sides" adds the other side of each sided site. Saved as one round at one time.
 */
export default function MeasureScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const { units } = useProfile();
  const day = useShownDay();
  const settings = useLifestyleSettings();
  // Tape readings are health data: without the consent the round is weight and height alone.
  const consented = useConsent('health_data').current;
  const tracked = useMemo(() => (consented ? (settings?.trackedMeasurements ?? []) : []) as Series[], [consented, settings]);
  const [bothSides, setBothSides] = useState(() => tracksBothSides(tracked));
  const [values, setValues] = useState<Record<string, number>>({});
  const rows = useMemo(() => roundSeries(tracked, bothSides), [tracked, bothSides]);
  // The previous value of each series, kept live (an agent's measurement lands here too).
  const previous = useLatestReadings(rows, day);
  const hide = useHideNumbers();
  const readings = rows.filter((r) => values[seriesKey(r)] != null).map((r) => ({ ...r, value: values[seriesKey(r)]! }));
  const save = async () => {
    if (!readings.length) return;
    const out = await quiet(engine, 'log_measurements', { readings, at: atOnDay(day, engine.now()), note: '' });
    if (out) router.back();
  };
  const footer = <PrimaryButton label={readings.length ? `Save ${readings.length}` : 'Save'} disabled={!readings.length} onPress={() => void save()} />;
  return (
    <Screen title={`Measurements, ${dayTitle(day).toLowerCase()}`} footer={footer}>
      {!settings ? (
        <Skeleton width="100%" height={t.size.sitePicture * 3} />
      ) : (
        <View style={{ gap: t.space.lg }}>
          {tracked.some((s) => s.side !== 'none') ? <FormGroup><ToggleRow label="Both sides" checked={bothSides} onToggle={() => setBothSides(!bothSides)} /></FormGroup> : null}
          <AgentAdding root="body_measurements" thing="a measurement" />
          <FormGroup>
          {rows.map((r, i) => {
            const prev = previous.get(seriesKey(r))?.[0];
            const unit = measurementUnit(r.kind, units);
            return (
              <GroupRow key={seriesKey(r)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
                <SiteArt site={r.kind} size={t.size.sitePicture} color={t.colors.inkMuted} mark={t.colors.accent} side={r.side === 'none' ? undefined : r.side} />
                <View style={{ flex: 1, gap: t.space.xs }}>
                  <CellField label={`${siteLabel(r)} (${UNITS[unit].symbol})`}>
                    <NumberCell si={values[seriesKey(r)]} unit={unit} locked={false} label={siteLabel(r)} group="tape" order={i} onCommit={(si) => setValues((v) => { const n = { ...v }; if (si != null && si > 0) n[seriesKey(r)] = si; else delete n[seriesKey(r)]; return n; })} />
                  </CellField>
                  <Label>{prev ? `Last: ${measurementText(units, r.kind, prev.value, hide)}, ${dayInWords(dayOfAt(prev.at))}` : ' '}</Label>
                </View>
              </View>
              </GroupRow>
            );
          })}
          </FormGroup>
          {consented ? <Chip label="Sites and schedule" onPress={() => router.push('/profile/sites')} /> : null}
        </View>
      )}
    </Screen>
  );
}
