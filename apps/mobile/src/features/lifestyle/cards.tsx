import { memo } from 'react';
import { View } from 'react-native';
import { compareInstants, formatSI, rateDirection, type CommandOutput, type ResolvedUnits } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { useTheme } from '../../theme/ThemeProvider';
import { CardAmount } from '../../ui/Amount';
import { Card as Frame, CardTitle } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { TextButton } from '../../ui/TextButton';
import { Body, Label } from '../../ui/Text';
import { dayTitle } from '../diet/days';
import { HIDDEN } from '../diet/format';
import { StageBar } from '../sleep/SleepParts';
import { durationText, verdictText } from '../sleep/format';
import { baselinesOf, nightsOf, type SleepList } from '../sleep/types';
import { clockText } from './time';

/** The card frame every Lifestyle section shares (the Food card draws the same); the whole card opens its section. */
function Card({ title, actions, children, label, onOpen }: { title: string; actions?: React.ReactNode; children: React.ReactNode; label: string; onOpen: () => void }) {
  const t = useTheme();
  return (
    <Frame onPress={onOpen} label={label}>
      <CardTitle title={title} aside={actions ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>{actions}</View> : undefined} />
      {children}
    </Frame>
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
  const clock = useClock();
  const main = nightsOf(sleep).find((n) => n.isMain && n.shown) ?? null;
  const m = main?.metrics ?? null;
  const day = sleep?.days[0] ?? null;
  const hrv = baselinesOf(sleep).find((b) => b.signal === 'hrv_rmssd' && b.sourceId === main?.sourceId) ?? null;
  const total = day ? durationText(day.totalSleepS) : null;
  const upTo = day?.upTo ? 'up to' : undefined;
  const detail = [
    m?.startMin != null && m.endMin != null ? `${clock(clockText(m.startMin))} – ${clock(clockText(m.endMin))}` : null,
    m?.efficiency != null ? `${Math.round(m.efficiency * 100)}% efficiency` : null,
    day && day.naps > 0 ? `with ${day.naps} ${day.naps === 1 ? 'nap' : 'naps'}` : null,
    hrv ? `HRV ${verdictText(hrv.verdict)}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <Card
      title="Sleep"
      label={total ? ['Sleep', upTo, total].filter(Boolean).join(' ') : 'No sleep recorded'}
      onOpen={onOpen}
      actions={
        !main || !checkedIn ? (
          <>
            {!main ? <Chip active glyph="plus" label="Log sleep" onPress={onLog} /> : null}
            {!checkedIn ? <Chip active glyph="check" label="Check in" onPress={onCheckIn} /> : null}
          </>
        ) : undefined
      }
    >
      {m && total ? (
        <>
          <CardAmount lead={upTo} value={total} detail={detail} />
          {m.stages ? <StageBar stages={m.stages} /> : null}
        </>
      ) : (
        <Label>Nothing logged for this night</Label>
      )}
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
  const latest = body?.weighIns.reduce<(typeof body.weighIns)[number] | null>((a, w) => (!a || compareInstants(w.at, a.at) > 0 ? w : a), null) ?? null;
  const last = body?.trend[body.trend.length - 1] ?? null;
  const rate = body?.rate ?? null;
  const dir = rate ? rateDirection(rate) : null;
  const arrow = dir === 'up' ? '↑' : dir === 'down' ? '↓' : '→';
  const weight = latest ? (hide ? HIDDEN : formatSI(units.body_mass, latest.massKg)) : null;
  // A smoothed weight says nothing until there are weigh-ins enough for a rate: beside the first ones it only reads as another weight.
  const trend = !rate || !last ? null : hide ? `trend ${dir}` : `trend ${formatSI(units.body_mass, last.trendKg)}, ${arrow} ${formatSI(units.body_mass, Math.abs(rate.kgPerWeek))} a week`;
  const detail = [last ? dayTitle(last.day) : null, trend, due].filter(Boolean).join(' · ');
  return (
    <Card title="Body" label={weight ? `Latest weight ${weight}, ${detail}` : 'No weigh-ins yet'} onOpen={onOpen} actions={<Chip active glyph="plus" label="Weigh in" onPress={onWeighIn} />}>
      {weight ? <CardAmount value={weight} detail={detail} /> : <Label>{['No weigh-ins in the last weeks', due].filter(Boolean).join(' · ')}</Label>}
    </Card>
  );
});

/**
 * Steps for the day (X-12), against the step target when one is set: the preferred source's count,
 * imported from Health Connect or Apple Health. With none, `onLink` (when the phone has a health store)
 * offers to link it beside the steps of the last weeks, which the card opens otherwise.
 */
export function StepsLine({ steps, target, onLink, onOpen }: { steps: number | null; target: number | null; onLink?: () => void; onOpen: () => void }) {
  const t = useTheme();
  return (
    <Frame {...(steps == null && onLink ? {} : { onPress: onOpen })}>
      <CardTitle
        title="Steps"
        aside={
          steps == null && onLink ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1, justifyContent: 'flex-end', columnGap: t.space.md }}>
              <TextButton label="Weeks" accessibilityLabel="Steps by week" onPress={onOpen} />
              <TextButton label="Link steps" onPress={onLink} />
            </View>
          ) : (
            <Body weight="500" tone={steps == null ? 'muted' : 'ink'}>{steps == null ? 'None imported' : `${steps.toLocaleString('en')}${target ? ` / ${target.toLocaleString('en')}` : ''}`}</Body>
          )
        }
      />
    </Frame>
  );
}
