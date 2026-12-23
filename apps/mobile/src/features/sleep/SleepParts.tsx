/**
 * The sleep screens' parts (lifestyle S-2…S-5, 2.8, 2.10), each drawing what `list_sleep` (the shared
 * handler) computed: the stage bar and hypnogram of a night, its figures (tap one for its definition
 * and source; a figure the source can't give is absent, never zero), vitals against the user's own
 * normal, tags with their rules, and the figures over time (averages, need and debt, regularity and
 * SRI, social jet lag, recovery signals, tag comparisons with counts). Props in, so render tests draw
 * them from a real engine.
 */
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { SLEEP, SLEEP_TAGS, type Baseline, type NightMetrics, type TagComparison } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { StatCell } from '../../ui/StatStrip';
import { Body, Kicker, Label } from '../../ui/Text';
import { clockText, comparisonText, durationText, recoveryText, shiftText, SIGNAL_LABEL, TAG_LABEL, TAG_RULE, verdictText, vitalText } from './format';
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
  { id: 'totalSleep', label: 'Total sleep', definition: 'Light, deep, REM and unstaged sleep added up; without awake segments, the time awake you entered is taken off. A manual night without minutes awake reads "up to".' },
  { id: 'timeInBed', label: 'Time in bed', definition: 'From getting into bed to getting out of it. Shown when the source or your entry gives in-bed times.' },
  { id: 'latency', label: 'Time to fall asleep', definition: 'From starting to try to sleep (else getting into bed) to the first sleep.' },
  { id: 'waso', label: 'Awake after falling asleep', definition: 'Time awake between first falling asleep and the last sleep of the night.' },
  { id: 'awakenings', label: 'Awakenings', definition: `Times awake inside the night that lasted at least ${SLEEP.minAwakeningS} s (two 30-second scoring epochs), or the number you entered.` },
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

/** The night's figures as a grid; a tap opens the figure's definition and source (S-2). */
export const MetricGrid = memo(function MetricGrid({ metrics, onPick }: { metrics: NightMetrics; onPick: (id: MetricId) => void }) {
  const clock = useClock();
  const t = useTheme();
  const values = metricValues(metrics, clock);
  const shown = METRICS.filter((m) => values[m.id] != null);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space.md }}>
      {shown.map((m) => (
        <Pressable key={m.id} accessibilityRole="button" accessibilityHint="Shows what it means and where it came from" onPress={() => onPick(m.id)} style={{ width: t.size.columns.half, paddingRight: t.space.sm }}>
          <StatCell stat={{ label: m.label, value: values[m.id]! }} />
        </Pressable>
      ))}
    </View>
  );
});

/** Overnight vitals (S-2) with each one's week against the user's own normal (S-4), per source. */
export const VitalsPanel = memo(function VitalsPanel({ night, baselines }: { night: SleepNight; baselines: readonly Baseline[] }) {
  const t = useTheme();
  if (!night.vitals.length) return <Label>No overnight vitals from this source.</Label>;
  return (
    <View style={{ gap: t.space.sm }}>
      {night.vitals.map((v) => {
        const b = baselines.find((x) => x.signal === v.vitalId && x.sourceId === night.sourceId);
        return (
          <View key={v.vitalId} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.md }}>
            <Label>{SIGNAL_LABEL[v.vitalId] ?? v.vitalId}</Label>
            <View style={{ alignItems: 'flex-end' }}>
              <Body weight="500">{vitalText(v.vitalId, v.value)}</Body>
              <Label>{b ? `this week ${verdictText(b.verdict)}` : `your normal needs ${SLEEP.baselineMinNights} nights`}</Label>
            </View>
          </View>
        );
      })}
    </View>
  );
});

/**
 * The night's tags (S-5): automatic ones (from food, caffeine, alcohol and workouts) and the user's.
 * A tap on an on tag takes it off; on an off one adds it. An automatic tag's rule shows under it.
 */
export const TagChips = memo(function TagChips({ tags, onToggle }: { tags: readonly string[]; onToggle: (tag: string, on: boolean) => void }) {
  const t = useTheme();
  const autoOn = SLEEP_TAGS.filter((x) => x.automatic && tags.includes(x.id));
  return (
    <View style={{ gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Tags">
        {SLEEP_TAGS.map((x) => (
          <Chip key={x.id} label={TAG_LABEL[x.id] ?? x.id} active={tags.includes(x.id)} onPress={() => onToggle(x.id, !tags.includes(x.id))} />
        ))}
      </View>
      {autoOn.map((x) => (
        <Label key={x.id}>{`${TAG_LABEL[x.id]}: ${TAG_RULE[x.id]}`}</Label>
      ))}
    </View>
  );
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
    <View style={{ gap: t.space.lg }}>
      <View style={{ flexDirection: 'row' }}>
        <StatCell stat={{ label: `${SLEEP.averageWindows[0]}-day average`, value: week ? durationText(week.meanS) : '—' }} />
        <StatCell stat={{ label: `${SLEEP.averageWindows[1]}-day average`, value: month ? durationText(month.meanS) : '—' }} />
      </View>
      {week || month ? <Label>{`Averages over the days with sleep: ${week?.days ?? 0} of ${SLEEP.averageWindows[0]}, ${month?.days ?? 0} of ${SLEEP.averageWindows[1]}.`}</Label> : null}
      <View style={{ gap: t.space.xs }}>
        <Kicker tone="muted">Need and debt</Kicker>
        {sleep.needS != null ? (
          <Body>{`You need ${durationText(sleep.needS)}.${sleep.debt ? ` Over the last ${sleep.debt.days} ${sleep.debt.days === 1 ? 'day' : 'days'} with sleep: ${sleep.debt.debtS > 0 ? `${durationText(sleep.debt.debtS)} short` : sleep.debt.debtS < 0 ? `${durationText(-sleep.debt.debtS)} over` : 'right on it'}.` : ''}`}</Body>
        ) : (
          <Label>Set your sleep need in Profile, Lifestyle (or your birth date, for a proposal).</Label>
        )}
      </View>
      <View style={{ gap: t.space.xs }}>
        <Kicker tone="muted">Regularity</Kicker>
        {reg ? (
          <Body>{`Over your last ${reg.blocks} nights, falling asleep moves about ${Math.round(reg.startSdMin)} min, waking about ${Math.round(reg.endSdMin)} min and the midpoint about ${Math.round(reg.midpointSdMin)} min night to night.`}</Body>
        ) : (
          <Label>Regularity needs a few nights.</Label>
        )}
        {sleep.sleepRegularityIndex != null ? <Body>{`Sleep Regularity Index: ${Math.round(sleep.sleepRegularityIndex)} of 100 over ${SLEEP.sriDays} days (100 is the same sleep and wake times every day).`}</Body> : <Label>{`The Sleep Regularity Index needs one source to record each of the last ${SLEEP.sriDays} nights.`}</Label>}
      </View>
      <View style={{ gap: t.space.xs }}>
        <Kicker tone="muted">Social jet lag</Kicker>
        {jet ? (
          <Body>{`On free days your sleep midpoint is ${shiftText(jet.minutes)} than on work days (${jet.freeNights} free nights, ${jet.workNights} work nights in ${SLEEP.socialJetLagWindowDays} days).`}</Body>
        ) : (
          <Label>Needs your work days (Profile, Lifestyle) and nights on both kinds of day.</Label>
        )}
      </View>
      <View style={{ gap: t.space.xs }}>
        <Kicker tone="muted">Recovery signals</Kicker>
        {signals.length ? signals.map((b) => <Body key={`${b.signal}:${b.sourceId}`}>{recoveryText(b)}</Body>) : <Label>{`Your normal needs ${SLEEP.baselineMinNights} nights from one source; one night alone swings too much to judge.`}</Label>}
      </View>
      <View style={{ gap: t.space.xs }}>
        <Kicker tone="muted">What affects your sleep</Kicker>
        {comparisons.length ? comparisons.map((c) => <Body key={`${c.tag}:${c.metric}`}>{comparisonText(c)}</Body>) : <Label>{`After ${SLEEP.compareAfterDays / 7} weeks, nights with a tag are compared with nights without it, once there are ${SLEEP.compareMinEach} of each.`}</Label>}
      </View>
    </View>
  );
});
