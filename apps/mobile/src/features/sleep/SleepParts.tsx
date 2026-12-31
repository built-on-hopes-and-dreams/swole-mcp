/**
 * The sleep screens' parts (lifestyle S-2…S-5, 2.8, 2.10), each drawing what `list_sleep` (the shared
 * handler) computed: the stage bar and hypnogram of a night, its figures (tap one for its definition
 * and source; a figure the source can't give is absent, never zero), vitals against the user's own
 * normal, tags with their rules, and the figures over time (averages, need and debt, regularity and
 * SRI, social jet lag, recovery signals, tag comparisons with counts). Props in, so render tests draw
 * them from a real engine.
 */
import { memo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { SLEEP, SLEEP_TAGS, type Baseline, type NightMetrics, type TagComparison } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { dayDate } from '../../lib/dates';
import { useTheme } from '../../theme/ThemeProvider';
import { Columns } from '../../ui/Columns';
import { StatCell } from '../../ui/StatStrip';
import { Card } from '../../ui/Card';
import { GroupRow } from '../../ui/FormGroup';
import { NavRow } from '../../ui/NavRow';
import { Section } from '../../ui/Section';
import { SectionTitle } from '../../ui/SectionTitle';
import { TextButton } from '../../ui/TextButton';
import { PickedChips } from '../../ui/PickedChips';
import { useCardWidth } from '../../ui/page';
import { Body, Figure, Label } from '../../ui/Text';
import { useOneSize } from '../../ui/useOneSize';
import { WeekBars } from '../../ui/WeekBars';
import { clockText, comparisonText, durationText, recoveryText, shiftText, SIGNAL_LABEL, TAG_LABEL, verdictText, vitalText } from './format';
import { jetLagOf, regularityOf, type SleepList, type SleepNight } from './types';

type Stages = NonNullable<NightMetrics['stages']>;
const SHOWN_STAGES = ['deep', 'rem', 'light', 'unstaged', 'awake'] as const;
const STAGE_LABEL: Record<string, string> = { deep: 'Deep', rem: 'REM', light: 'Light', unstaged: 'Asleep', asleep: 'Asleep', awake: 'Awake', out_of_bed: 'Out of bed' };

/** Stage minutes as one bar, each stage its share of the night (S-2), with a legend. */
export const StageBar = memo(function StageBar({ stages }: { stages: Stages }) {
  const t = useTheme();
  const total = SHOWN_STAGES.reduce((a, k) => a + stages[k], 0) || 1;
  const color = (k: (typeof SHOWN_STAGES)[number]) => t.colors.sleepStage[k === 'unstaged' ? 'asleep' : k];
  const parts = SHOWN_STAGES.filter((k) => stages[k] > 0);
  return (
    <View style={{ gap: t.space.xs }} accessible accessibilityLabel={parts.map((k) => `${STAGE_LABEL[k]} ${durationText(stages[k])}`).join(', ')}>
      <View style={{ flexDirection: 'row', height: t.space.sm, borderRadius: t.radius.pill, overflow: 'hidden' }}>
        {parts.map((k) => (
          <View key={k} style={{ flex: stages[k] / total, backgroundColor: color(k) }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
        {parts.map((k) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            <View style={{ width: t.space.sm, height: t.space.sm, borderRadius: t.radius.pill, backgroundColor: color(k) }} />
            <Label>{`${STAGE_LABEL[k]} ${durationText(stages[k])}`}</Label>
          </View>
        ))}
      </View>
    </View>
  );
});

/** Rows of the hypnogram, top to bottom: awake highest, deep lowest. Unstaged sleep sits with light. */
const LEVEL: Record<string, number> = { out_of_bed: 0, awake: 0, rem: 1, light: 2, asleep: 2, deep: 3 };

/** The night's stages over time (S-2): one row per stage, the night's local start and end under it. */
export const Hypnogram = memo(function Hypnogram({ segments, width, startMin, endMin }: { segments: readonly { start: string; end: string; stage: string }[]; width: number; startMin: number | null; endMin: number | null }) {
  const clock = useClock();
  const t = useTheme();
  const h = t.size.hypnogram;
  if (!segments.length) return null;
  const t0 = Math.min(...segments.map((s) => Date.parse(s.start)));
  const t1 = Math.max(...segments.map((s) => Date.parse(s.end)));
  const span = t1 - t0 || 1;
  const row = h / 4;
  const x = (ms: number) => ((ms - t0) / span) * width;
  return (
    <View style={{ gap: t.space.xs }} accessible accessibilityLabel={`Stages through the night, ${segments.length} segments`}>
      <Svg width={width} height={h}>
        {[1, 2, 3].map((i) => (
          <Line key={i} x1={0} y1={i * row} x2={width} y2={i * row} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
        ))}
        {segments.map((s, i) => (
          <Rect
            key={i}
            x={x(Date.parse(s.start))}
            y={LEVEL[s.stage]! * row + t.space.xs}
            width={Math.max(1, x(Date.parse(s.end)) - x(Date.parse(s.start)))}
            height={row - t.space.sm}
            fill={t.colors.sleepStage[s.stage as keyof typeof t.colors.sleepStage]}
          />
        ))}
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Label>{startMin != null ? clock(clockText(startMin)) : ''}</Label>
        <Label>Awake · REM · Light · Deep</Label>
        <Label>{endMin != null ? clock(clockText(endMin)) : ''}</Label>
      </View>
    </View>
  );
});

/** Each figure of a night: its name, how it reads, its definition (lifestyle 2.8, one definition for every source). */
export const METRICS = [
  { id: 'totalSleep', label: 'Total sleep', definition: 'All your sleep in the night, without the time awake.' },
  { id: 'timeInBed', label: 'Time in bed', definition: 'From getting into bed to getting out of it.' },
  { id: 'latency', label: 'Time to fall asleep', definition: 'From starting to try to sleep (else getting into bed) to the first sleep.' },
  { id: 'waso', label: 'Awake after falling asleep', definition: 'Time awake between first falling asleep and the last sleep of the night.' },
  { id: 'awakenings', label: 'Awakenings', definition: 'Times awake inside the night.' },
  { id: 'efficiency', label: 'Efficiency', definition: 'Total sleep as a share of time in bed.' },
  { id: 'start', label: 'Fell asleep', definition: 'The start of the first sleep, on the clock where you slept.' },
  { id: 'end', label: 'Woke up', definition: 'The end of the last sleep, on the clock where you woke.' },
  { id: 'midpoint', label: 'Midpoint', definition: 'Halfway between falling asleep and waking: the steadiest marker of your body clock.' },
  { id: 'deep', label: 'Deep', definition: 'Deep sleep minutes and their share of total sleep, as the source scored them.' },
  { id: 'rem', label: 'REM', definition: 'REM sleep minutes and their share of total sleep, as the source scored them.' },
  { id: 'light', label: 'Light', definition: 'Light sleep minutes and their share of total sleep, as the source scored them.' },
] as const;
export type MetricId = (typeof METRICS)[number]['id'];

/** The value of each figure a night has; absent figures are left out (S-2: absent, not zero). */
export function metricValues(m: NightMetrics, clock: (hhmm: string) => string): Partial<Record<MetricId, string>> {
  const v: Partial<Record<MetricId, string>> = {};
  if (m.totalSleepS != null) v.totalSleep = `${m.totalSleepUpTo ? 'up to ' : ''}${durationText(m.totalSleepS)}`;
  if (m.timeInBedS != null) v.timeInBed = durationText(m.timeInBedS);
  if (m.latencyS != null) v.latency = durationText(m.latencyS);
  if (m.wasoS != null) v.waso = durationText(m.wasoS);
  if (m.awakenings != null) v.awakenings = String(m.awakenings);
  if (m.efficiency != null) v.efficiency = `${Math.round(m.efficiency * 100)}%`;
  if (m.startMin != null) v.start = clock(clockText(m.startMin));
  if (m.endMin != null) v.end = clock(clockText(m.endMin));
  if (m.midpointMin != null) v.midpoint = clock(clockText(m.midpointMin));
  if (m.stages && m.stageShares) for (const k of ['deep', 'rem', 'light'] as const) v[k] = `${durationText(m.stages[k])} · ${Math.round(m.stageShares[k] * 100)}%`;
  return v;
}

/** The figures every night has, side by side under its total. */
const TIMES: readonly MetricId[] = ['start', 'end', 'midpoint'];

/**
 * The night in figures; a tap opens a figure's definition and source (S-2). How long you slept that day leads, said once, against the target;
 * the clock times stand under it in three equal columns, and what only a watch or a filled-in night knows in two, all at one size.
 */
export const NightFigures = memo(function NightFigures({ metrics, day, needS, onPick }: { metrics: NightMetrics; /** The day's sleep, naps included. */ day: { totalSleepS: number; upTo: boolean; naps: number } | null; needS: number | null; onPick: (id: MetricId) => void }) {
  const clock = useClock();
  const t = useTheme();
  const values = metricValues(metrics, clock);
  const cells = METRICS.filter((m) => m.id !== 'totalSleep' && values[m.id] != null);
  const rows = [cells.filter((m) => TIMES.includes(m.id)), cells.filter((m) => !TIMES.includes(m.id))];
  const { size, onCell, measured } = useOneSize(rows[0]!.map((m) => values[m.id]!), t.type.cardValue, true);
  const total = day?.totalSleepS ?? metrics.totalSleepS;
  const naps = day?.naps ? `with ${day.naps} ${day.naps === 1 ? 'nap' : 'naps'}` : null;
  const upTo = day?.upTo ?? metrics.totalSleepUpTo;
  const press = (id: MetricId) => ({ accessibilityRole: 'button', accessibilityHint: 'Shows what it means and where it came from', onPress: () => onPick(id) }) as const;
  return (
    <View style={{ gap: t.space.md }}>
      {measured}
      {total != null ? (
        <Pressable {...press('totalSleep')} style={{ gap: t.space.xs }}>
          <Label>{upTo ? 'Total sleep, up to' : 'Total sleep'}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.space.sm }}>
            <Figure size={t.type.hero}>{durationText(total)}</Figure>
            <Label>{[needS ? `of ${durationText(needS)}` : null, naps].filter(Boolean).join(', ')}</Label>
          </View>
        </Pressable>
      ) : null}
      {rows.map((row, r) =>
        row.length ? (
          <Columns key={r} of={r ? 2 : 3} gap={t.space.md} rowGap={t.space.md}>
            {row.map((m, i) => (
              <Pressable key={m.id} {...press(m.id)} onLayout={r || i ? undefined : onCell}>
                <StatCell stat={{ label: m.label, value: values[m.id]! }} size={size} />
              </Pressable>
            ))}
          </Columns>
        ) : null,
      )}
    </View>
  );
});

/** The last nights, a bar each against the target (S-3); a tapped one says its hours. The weeks before them are a page further. */
export const Nights = memo(function Nights({ nights, needS, onTrends }: { nights: readonly { day: string; totalSleepS: number | null }[]; needS: number | null; onTrends: () => void }) {
  const t = useTheme();
  const width = useCardWidth();
  const [day, setDay] = useState<string | null>(null);
  const slept = nights.flatMap((n) => (n.totalSleepS == null ? [] : [n.totalSleepS]));
  const at = nights.find((n) => n.day === day) ?? null;
  const says = (n: (typeof nights)[number]) => (n.totalSleepS == null ? 'No sleep recorded' : durationText(n.totalSleepS));
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title="Nights" action={<TextButton label="Trends" onPress={onTrends} />} />
      <Card gap="md">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: t.space.sm }}>
          <Label>{at ? dayDate(at.day) : `Last ${nights.length} nights`}</Label>
          {at ? <Label tone="ink" style={{ fontWeight: '700' }}>{says(at)}</Label> : slept.length > 1 ? <Label>{`${durationText(slept.reduce((a, b) => a + b, 0) / slept.length)} a night`}</Label> : null}
        </View>
        <WeekBars
          width={width}
          label="Sleep by night"
          bars={nights.map((n) => ({ key: n.day, from: dayDate(n.day).slice(0, 3), value: n.totalSleepS, marks: [needS], says: `${dayDate(n.day)}, ${says(n)}` }))}
          selected={at?.day ?? null}
          onSelect={(d) => setDay(d === day ? null : d)}
        />
        {needS ? <Label>Line: your target</Label> : null}
      </Card>
    </View>
  );
});

/** Overnight vitals (S-2) with each one's week against the user's own normal (S-4), per source. */
export const VitalsPanel = memo(function VitalsPanel({ night, baselines }: { night: SleepNight; baselines: readonly Baseline[] }) {
  if (!night.vitals.length) return null;
  return (
    <Section title="Overnight">
      {night.vitals.map((v) => {
        const b = baselines.find((x) => x.signal === v.vitalId && x.sourceId === night.sourceId);
        return <NavRow plain="reading" key={v.vitalId} title={SIGNAL_LABEL[v.vitalId] ?? v.vitalId} detail={b ? `This week ${verdictText(b.verdict)}` : undefined} value={vitalText(v.vitalId, v.value)} />;
      })}
    </Section>
  );
});

/** The night's tags, only the ones it has, and a list to add more from. One the app set from what was logged says so (`why`). */
export const NightTags = memo(function NightTags({ tags, onChange }: { tags: readonly string[]; onChange: (tags: string[]) => void }) {
  return <PickedChips label="Tags" add="Add tag" kicker="Sleep" options={SLEEP_TAGS.map((x) => ({ value: x.id as string, label: TAG_LABEL[x.id] ?? x.id, why: x.automatic ? 'from your log' : undefined }))} value={tags} onChange={onChange} />;
});

/**
 * Sleep over time (S-3, S-4, S-5), all from list_sleep: 7- and 28-day averages, need and debt,
 * regularity (how much start, end and midpoint move) and the Sleep Regularity Index, social jet lag,
 * recovery signals in plain words, and tag comparisons with counts once there are enough nights.
 */
export const OverTime = memo(function OverTime({ sleep }: { sleep: SleepList }) {
  const t = useTheme();
  const reg = regularityOf(sleep);
  const jet = jetLagOf(sleep);
  const signals = sleep.baselines as Baseline[];
  const comparisons = sleep.comparisons as TagComparison[];
  const week = sleep.averages.week;
  const month = sleep.averages.month;
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title="Over time" />
      <Card gap="md">
        <Columns of={2} gap={t.space.md}>
          <StatCell stat={{ label: `${SLEEP.averageWindows[0]}-day average`, value: week ? durationText(week.meanS) : '—' }} />
          <StatCell stat={{ label: `${SLEEP.averageWindows[1]}-day average`, value: month ? durationText(month.meanS) : '—' }} />
        </Columns>
        {sleep.needS != null ? (
          <Columns of={2} gap={t.space.md}>
            <StatCell stat={{ label: 'Need', value: durationText(sleep.needS) }} />
            <StatCell stat={{ label: sleep.debt && sleep.debt.debtS < 0 ? 'Over' : 'Debt', value: sleep.debt ? durationText(Math.abs(sleep.debt.debtS)) : '—' }} />
          </Columns>
        ) : null}
        {sleep.sleepRegularityIndex != null || jet ? (
          <Columns of={2} gap={t.space.md}>
            <StatCell stat={{ label: 'Regularity index', value: sleep.sleepRegularityIndex != null ? String(Math.round(sleep.sleepRegularityIndex)) : '—' }} />
            <StatCell stat={{ label: 'Social jet lag', value: jet ? shiftText(jet.minutes) : '—' }} />
          </Columns>
        ) : null}
        {reg ? <Label>{`Night to night: asleep ±${Math.round(reg.startSdMin)} min, awake ±${Math.round(reg.endSdMin)} min, midpoint ±${Math.round(reg.midpointSdMin)} min`}</Label> : null}
      </Card>
      {signals.length ? (
        <Section title="Recovery signals">
          {signals.map((b) => (
            <GroupRow key={`${b.signal}:${b.sourceId}`}>
              <Body>{recoveryText(b)}</Body>
            </GroupRow>
          ))}
        </Section>
      ) : null}
      {comparisons.length ? (
        <Section title="What affects your sleep">
          {comparisons.map((c) => (
            <GroupRow key={`${c.tag}:${c.metric}`}>
              <Body>{comparisonText(c)}</Body>
            </GroupRow>
          ))}
        </Section>
      ) : null}
    </View>
  );
});
