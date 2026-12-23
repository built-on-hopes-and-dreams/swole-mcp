import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { MEASUREMENT_SITES, UNITS } from '@swole/shared';
import { useLocal } from '../../../../data/hooks';
import { quiet } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, dayTitle, useShownDay } from '../../../../features/diet/days';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { lengthText, seriesKey, siteLabel } from '../../../../features/body/format';
import { dayOfAt } from '../../../../features/body/hooks';
import { roundSeries, tracksBothSides, type Series } from '../../../../features/body/rounds';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { useProfile } from '../../../../features/profile/data';
import { SiteArt, useTheme } from '../../../../theme/ThemeProvider';
import type { SiteId } from '../../../../theme/bodyArt';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Body, Label } from '../../../../ui/Text';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Measurements (lifestyle B-2, 2.10): one round of the tracked sites, each with its picture of where
 * the tape goes, the keypad (next moves down the list, so 8 sites take under 90 s) and the previous
 * value; "both sides" adds the other side of each sided site. Saved as one round at one time.
 */
export default function MeasureScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const { units } = useProfile();
  const day = useShownDay();
  const settings = useLifestyleSettings();
  const tracked = (settings?.trackedSites ?? []) as Series[];
  const [bothSides, setBothSides] = useState(() => tracksBothSides(tracked));
  const [values, setValues] = useState<Record<string, number>>({});
  const rows = useMemo(() => roundSeries(tracked, bothSides), [tracked, bothSides]);
  // The previous value of each series, kept live (an agent's measurement lands here too).
  const previous = useLocal(engine, ['circumference_readings'], () => {
    const m = new Map<string, { lengthM: number; at: string }>();
    for (const r of engine.aggregates('circumference_reading', {}, [['at', 'desc']])) if (!m.has(seriesKey(r.value))) m.set(seriesKey(r.value), { lengthM: r.value.lengthM, at: r.value.at });
    return m;
  });
  const readings = rows.filter((r) => values[seriesKey(r)] != null).map((r) => ({ ...r, lengthM: values[seriesKey(r)]! }));
  const save = async () => {
    if (!readings.length) return;
    const out = await quiet(engine, 'log_measurements', { readings, at: atOnDay(day, engine.now()), note: '' });
    if (out) router.back();
  };
  const footer = <PrimaryButton label={readings.length ? `Save ${readings.length} ${readings.length === 1 ? 'site' : 'sites'}` : 'Save'} disabled={!readings.length} onPress={() => void save()} />;
  return (
    <Screen footer={footer}>
      <PageHeader eyebrow="Body" title="Measurements" sub={dayTitle(day)} />
      {!settings ? (
        <Skeleton width="100%" height={t.size.sitePicture * 3} />
      ) : !tracked.length ? (
        <View style={{ gap: t.space.md }}>
          <Body tone="muted">Pick the sites you measure first.</Body>
          <Chip label="Tracked sites" onPress={() => router.push('/profile/sites')} />
        </View>
      ) : (
        <View style={{ gap: t.space.lg }}>
          <ToggleRow label="Both sides" detail="Measure the left and right of arms, thighs and calves." checked={bothSides} onToggle={() => setBothSides(!bothSides)} />
          <AgentAdding root="circumference_readings" thing="measurements" />
          {rows.map((r, i) => {
            const prev = previous.get(seriesKey(r));
            const site = MEASUREMENT_SITES.find((s) => s.id === r.siteId)!;
            return (
              <View key={seriesKey(r)} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
                <SiteArt site={r.siteId as SiteId} size={t.size.sitePicture} color={t.colors.inkMuted} mark={t.colors.accent} side={r.side === 'none' ? undefined : r.side} />
                <View style={{ flex: 1, gap: t.space.xs }}>
                  <FieldFrame label={`${siteLabel(r)} (${UNITS[units.body_length].symbol})`}>
                    <NumberCell si={values[seriesKey(r)]} unit={units.body_length} locked={false} label={siteLabel(r)} group="tape" order={i} onCommit={(si) => setValues((v) => { const n = { ...v }; if (si != null && si > 0) n[seriesKey(r)] = si; else delete n[seriesKey(r)]; return n; })} />
                  </FieldFrame>
                  <Label>{prev ? `Last: ${lengthText(units, prev.lengthM)}, ${dayInWords(dayOfAt(prev.at))}` : `First ${site.label.toLowerCase()} measurement`}</Label>
                </View>
              </View>
            );
          })}
          <Label>Sites without a value are left out of this round.</Label>
        </View>
      )}
    </Screen>
  );
}
