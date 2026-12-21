import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { compareInstants, formatSI, rateDirection, type CommandOutput, type ResolvedUnits } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { TextButton } from '../../ui/TextButton';
import { Body, Display, Kicker, Label } from '../../ui/Text';
import { HIDDEN } from '../diet/format';
import { StageBar } from '../sleep/SleepParts';
import { durationText, verdictText } from '../sleep/format';
import { baselinesOf, nightsOf, type SleepList } from '../sleep/types';
import { clockText } from './time';

/** The card frame every Lifestyle section shares (the Food card draws the same); the whole card opens its section. */
function Card({ title, aside, children, label, onOpen }: { title: string; aside?: string; children: React.ReactNode; label: string; onOpen: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onOpen}
      style={({ pressed }) => ({ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, backgroundColor: pressed ? t.colors.raised : t.colors.surface, borderWidth: 1, borderColor: t.colors.line })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Kicker>{title}</Kicker>
        {aside ? <Label>{aside}</Label> : null}
      </View>
      {children}
    </Pressable>
  );
}

/**
 * Last night (lifestyle 2.10 Sleep card): the day's total sleep (main plus naps), efficiency, bed to
 * wake, the stage bar when the source stages, and HRV against the user's own normal, from list_sleep.
 * The card opens the sleep day; Check in shows until the morning check-in is done, Log sleep when
 * there is no night.
 */
export const SleepCard = memo(function SleepCard({
  sleep,
  checkedIn,
  onOpen,
  onCheckIn,
  onLog,
}: {
  sleep: SleepList | null;
  checkedIn: boolean;
  onOpen: () => void;
  onCheckIn: () => void;
  onLog: () => void;
}) {
  const t = useTheme();
  const main = nightsOf(sleep).find((n) => n.isMain && n.shown) ?? null;
  const m = main?.metrics ?? null;
  const day = sleep?.days[0] ?? null;
  const hrv = baselinesOf(sleep).find((b) => b.signal === 'hrv_rmssd' && b.sourceId === main?.sourceId) ?? null;
  const total = day ? `${day.upTo ? 'up to ' : ''}${durationText(day.totalSleepS)}` : null;
  return (
    <Card title="Sleep" aside={hrv ? `HRV ${verdictText(hrv.verdict)}` : undefined} label={total ? `Sleep ${total}` : 'No sleep recorded'} onOpen={onOpen}>
      {m && total ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.lg }}>
            <Display size={28}>{total}</Display>
            <View style={{ gap: t.space.xs }}>
              {m.efficiency != null ? <Label tone="ink">{`${Math.round(m.efficiency * 100)}% efficiency`}</Label> : null}
              {m.startMin != null && m.endMin != null ? <Label>{`${clockText(m.startMin)} – ${clockText(m.endMin)}`}</Label> : null}
            </View>
          </View>
          {m.stages ? <StageBar stages={m.stages} /> : null}
          {day && day.naps > 0 ? <Label>{`Includes ${day.naps} ${day.naps === 1 ? 'nap' : 'naps'}`}</Label> : null}
        </>
      ) : (
        <Body tone="muted">No sleep recorded for this night.</Body>
      )}
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        {!main ? <GhostButton label="Log sleep" tone="accent" glyph="plus" onPress={onLog} /> : null}
        {!checkedIn ? <GhostButton label="Check in" tone="accent" onPress={onCheckIn} /> : null}
      </View>
    </Card>
  );
});

/**
 * The latest weight and its trend (lifestyle 2.10 Body card), from list_body: the latest weigh-in,
 * the smoothed trend weight, its direction and weekly rate, and when the next measurements are due. Hide numbers keeps
 * the direction and hides every weight (X-6). The card opens Body; Weigh in opens the sheet.
 */
export const BodyCard = memo(function BodyCard({
  body,
  units,
  hide,
  due,
  onOpen,
  onWeighIn,
}: {
  body: CommandOutput<'list_body'> | null;
  units: ResolvedUnits;
  hide: boolean;
  due: string | null;
  onOpen: () => void;
  onWeighIn: () => void;
}) {
  const t = useTheme();
  const latest = body?.weighIns.reduce<(typeof body.weighIns)[number] | null>((a, w) => (!a || compareInstants(w.at, a.at) > 0 ? w : a), null) ?? null;
  const last = body?.trend[body.trend.length - 1] ?? null;
  const rate = body?.rate ?? null;
  const dir = rate ? rateDirection(rate) : null;
  const arrow = dir === 'up' ? '↑' : dir === 'down' ? '↓' : dir === 'steady' ? '→' : '';
  const weight = latest ? (hide ? HIDDEN : formatSI(units.body_mass, latest.massKg)) : null;
  const trend = last && !hide ? `trend ${formatSI(units.body_mass, last.trendKg)}` : 'trend';
  const rateText = rate == null ? null : hide ? `trend ${dir}` : `${arrow} ${formatSI(units.body_mass, Math.abs(rate.kgPerWeek))} a week`;
  return (
    <Card title="Body" aside={rateText ?? undefined} label={weight ? `Latest weight ${weight}${rateText ? `, ${rateText}` : ''}` : 'No weigh-ins yet'} onOpen={onOpen}>
      {weight ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.md }}>
          <Display size={28}>{weight}</Display>
          <Label>{`${trend}${dir ? ` · ${dir}` : ''}`}</Label>
        </View>
      ) : (
        <Body tone="muted">No weigh-ins in the last weeks.</Body>
      )}
      {due ? <Label tone="ink">{due}</Label> : null}
      <View style={{ flexDirection: 'row' }}>
        <GhostButton label="Weigh in" tone="accent" glyph="plus" onPress={onWeighIn} />
      </View>
    </Card>
  );
});

/**
 * Steps for the day (X-12), against the step target when one is set: the preferred source's count,
 * imported from Health Connect or Apple Health. With none, `onLink` (when the phone has a health store)
 * offers to link it.
 */
export function StepsLine({ steps, target, onLink }: { steps: number | null; target: number | null; onLink?: () => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <Label>Steps</Label>
      {steps == null && onLink ? (
        <TextButton label="Link steps" onPress={onLink} />
      ) : (
        <Body weight="500">{steps == null ? 'None imported' : `${steps.toLocaleString('en')}${target ? ` / ${target.toLocaleString('en')}` : ''}`}</Body>
      )}
    </View>
  );
}
