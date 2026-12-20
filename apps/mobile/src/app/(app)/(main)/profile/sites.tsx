import { View } from 'react-native';
import { MEASUREMENT_SITES } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { seriesKey } from '../../../../features/body/format';
import type { Series } from '../../../../features/body/rounds';
import { SiteArt, useTheme } from '../../../../theme/ThemeProvider';
import type { SiteId } from '../../../../theme/bodyArt';
import { Chip } from '../../../../ui/Chip';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Body, Kicker, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

/** Every series a site can have: its sides and poses (B-2). */
function variants(site: (typeof MEASUREMENT_SITES)[number]): Series[] {
  const sides = site.sided ? (['left', 'right'] as const) : (['none'] as const);
  const poses = site.posed ? (['relaxed', 'flexed'] as const) : (['none'] as const);
  return sides.flatMap((side) => poses.map((pose) => ({ siteId: site.id, side, pose })));
}

const variantLabel = (s: Series) => [s.side !== 'none' ? s.side : null, s.pose !== 'none' ? s.pose : null].filter(Boolean).join(', ') || 'Track';

/**
 * Tracked sites and cadence (lifestyle B-2, 2.10 profile additions): which tape sites the user
 * measures, each with its picture, left and right separately and the upper arm relaxed or flexed,
 * kept in the standard order; and how often a round is due (empty: no reminder on the Body card).
 */
export default function TrackedSitesScreen() {
  const t = useTheme();
  const { engine } = useUserScope();
  const s = useLifestyleSettings();
  const tracked = (s?.trackedSites ?? []) as Series[];
  const on = new Set(tracked.map(seriesKey));
  const toggle = (v: Series) => {
    const next = on.has(seriesKey(v)) ? tracked.filter((x) => seriesKey(x) !== seriesKey(v)) : [...tracked, v];
    const order = MEASUREMENT_SITES.flatMap(variants).map(seriesKey);
    void quiet(engine, 'update_lifestyle_settings', { trackedSites: [...next].sort((a, b) => order.indexOf(seriesKey(a)) - order.indexOf(seriesKey(b))) });
  };
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Measurements" sub="The sites you measure and how often." />
      {!s ? (
        <Skeleton width="100%" height={t.size.sitePicture * 4} />
      ) : (
        <View style={{ gap: t.space.xl }}>
          <View style={{ gap: t.space.sm }}>
            <Kicker>Every</Kicker>
            <FieldFrame label="Days between rounds">
              <NumberCell si={s.measurementCadenceDays ?? undefined} unit={null} locked={false} label="Days between measurement rounds" onCommit={(d) => void quiet(engine, 'update_lifestyle_settings', { measurementCadenceDays: d != null && d >= 1 ? Math.round(d) : null })} />
            </FieldFrame>
            <Label>Leave it empty for no "measurements due" line.</Label>
          </View>
          <View style={{ gap: t.space.lg }}>
            <Kicker>Sites</Kicker>
            {MEASUREMENT_SITES.map((site) => (
              <View key={site.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
                <SiteArt site={site.id as SiteId} size={t.size.sitePicture} color={t.colors.inkMuted} mark={t.colors.accent} />
                <View style={{ flex: 1, gap: t.space.sm }}>
                  <Body weight="500">{site.label}</Body>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
                    {variants(site).map((v) => (
                      <Chip key={seriesKey(v)} label={variantLabel(v)} active={on.has(seriesKey(v))} onPress={() => toggle(v)} />
                    ))}
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>
      )}
    </Screen>
  );
}
