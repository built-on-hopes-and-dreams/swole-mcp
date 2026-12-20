import { memo } from 'react';
import { View } from 'react-native';
import { formatSI, type CommandOutput, type NightMetrics, type ResolvedUnits } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Body, Display, Kicker, Label } from '../../ui/Text';
import { HIDDEN } from '../diet/format';

/** The card frame every Lifestyle section shares (the Food card draws the same). */
function Card({ title, aside, children, label }: { title: string; aside?: string; children: React.ReactNode; label: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={label} style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Kicker>{title}</Kicker>
        {aside ? <Label>{aside}</Label> : null}
      </View>
      {children}
    </View>
  );
}

const hm = (s: number) => `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')} min`;
const clock = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`;

interface Night {
  isMain: boolean;
  metrics: NightMetrics;
}
interface Baseline {
  signal: string;
  verdict: 'within' | 'lower' | 'higher';
}

/**
 * Last night (lifestyle 2.10 Sleep card): total sleep, efficiency, bed to wake, and HRV against the
 * user's own normal, from list_sleep. The sleep screens (check-in, manual entry, sleep day) open from
 * here once they are built (stage P2-C).
 */
export const SleepCard = memo(function SleepCard({ sleep }: { sleep: CommandOutput<'list_sleep'> | null }) {
  const t = useTheme();
  const main = (sleep?.nights as Night[] | undefined)?.find((n) => n.isMain) ?? null;
  const m = main?.metrics ?? null;
  const hrv = (sleep?.baselines as Baseline[] | undefined)?.find((b) => b.signal === 'hrv_rmssd') ?? null;
  const total = m?.totalSleepS != null ? `${m.totalSleepUpTo ? 'up to ' : ''}${hm(m.totalSleepS)}` : null;
  return (
    <Card title="Sleep" aside={hrv ? (hrv.verdict === 'within' ? 'HRV within your normal' : `HRV ${hrv.verdict} than your normal`) : undefined} label={total ? `Sleep ${total}` : 'No sleep recorded'}>
      {m && total ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.lg }}>
          <Display size={28}>{total}</Display>
          <View style={{ gap: 2 }}>
            {m.efficiency != null ? <Label tone="ink">{`${Math.round(m.efficiency * 100)}% efficiency`}</Label> : null}
            {m.startMin != null && m.endMin != null ? <Label>{`${clock(m.startMin)} – ${clock(m.endMin)}`}</Label> : null}
          </View>
        </View>
      ) : (
        <Body tone="muted">No sleep recorded for this night.</Body>
      )}
    </Card>
  );
});

/**
 * The latest weight and its trend (lifestyle 2.10 Body card), from list_body: the smoothed trend
 * weight, its direction and weekly rate. Hide numbers keeps the direction and hides every weight
 * (X-6). Weigh-in, measurements and photos open from here once built (stage P2-C).
 */
export const BodyCard = memo(function BodyCard({ body, units, hide }: { body: CommandOutput<'list_body'> | null; units: ResolvedUnits; hide: boolean }) {
  const t = useTheme();
  const last = body?.trend[body.trend.length - 1] ?? null;
  const rate = body?.rate ?? null;
  const dir = rate == null ? null : rate.lowKgPerWeek > 0 ? 'up' : rate.highKgPerWeek < 0 ? 'down' : 'steady';
  const arrow = dir === 'up' ? '↑' : dir === 'down' ? '↓' : dir === 'steady' ? '→' : '';
  const weight = last ? (hide ? HIDDEN : formatSI(units.body_mass, last.trendKg)) : null;
  const rateText = rate == null ? null : hide ? `trend ${dir}` : `${arrow} ${formatSI(units.body_mass, Math.abs(rate.kgPerWeek))} a week`;
  return (
    <Card title="Body" aside={rateText ?? undefined} label={weight ? `Trend weight ${weight}${rateText ? `, ${rateText}` : ''}` : 'No weigh-ins yet'}>
      {weight ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.md }}>
          <Display size={28}>{weight}</Display>
          <Label>{`trend${dir ? ` · ${dir}` : ''}`}</Label>
        </View>
      ) : (
        <Body tone="muted">No weigh-ins in the last weeks.</Body>
      )}
    </Card>
  );
});

/** Steps for the day (X-12), against the step target when one is set. Imported from Health Connect (stage P2-D). */
export function StepsLine({ steps, target }: { steps: number | null; target: number | null }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <Label>Steps</Label>
      <Body weight="500">{steps == null ? 'None imported' : `${steps.toLocaleString('en')}${target ? ` / ${target.toLocaleString('en')}` : ''}`}</Body>
    </View>
  );
}
