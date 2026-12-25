/**
 * The Progress tab's sections (lifestyle X-3, B-5, S-6, 2.9): Training (the workouts' analysis), Body,
 * Diet, Sleep and Together. Each figure is the shared reads' (list_body, get_nutrition_summary, list_sleep, the
 * performance series) or the shared progress functions' over them; nothing here computes a figure of
 * its own. Pure props in, so render tests draw them from a real engine. Hide numbers (X-6) hides body
 * weight, energy, expenditure, protein per kg and relative strength; sleep, steps, protein grams and
 * lifts stay.
 */
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { NUTRIENTS, dayNumber, formatSI, type DietWeek, type FocusGroup, type NutrientId, type ResolvedUnits, type SleepPerformance, type SleepWeek, type TrainingWeek } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { ScatterChart } from '../../ui/ScatterChart';
import { StatStrip } from '../../ui/StatStrip';
import { TargetBar } from '../../ui/TargetBar';
import { TimeChart } from '../../ui/TimeChart';
import { WeekBars } from '../../ui/WeekBars';
import { Card } from '../../ui/Card';
import { SectionTitle } from '../../ui/SectionTitle';
import { Body, Label } from '../../ui/Text';
import { TrendPanel, type BodyData } from '../body/BodyParts';
import { dayOfAt, measurementText, seriesKey, siteLabel, weightText } from '../body/format';
import { dayTitle } from '../diet/days';
import { HIDDEN, energyNumber, energyText, nutrientAmount, type DietUnits } from '../diet/format';
import { durationText } from '../sleep/format';
import { formatStat } from '../workout/format';
import { formatLength } from '../../lib/elapsed';
import type { LiftView } from './lifts';
import { InfoButton } from '../../ui/InfoButton';

const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const pct = (f: number) => `${Math.round(f * 100)}%`;
const signedPct = (f: number) => `${f > 0 ? '+' : f < 0 ? '−' : ''}${Math.abs(Math.round(f * 1000) / 10)}%`;

/** A part of the Progress page: its name, then its figures and charts on one card. */
export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }} accessibilityRole="summary">
      <SectionTitle title={title} />
      <Card gap="md">{children}</Card>
    </View>
  );
}

// ── Training ──────────────────────────────────────────────────────────────────

/**
 * Training over the range (X-3, tabs.md "analysis"): the range's sessions, sets, volume and length, the
 * weekly volume and sets as bars, medals by week, and where the work went by muscle group. Every
 * figure is the recap's own (WORKOUT_STATS, muscleStimulus) summed by the shared progress functions.
 */
export const TrainingProgress = memo(function TrainingProgress({ weeks, focus, units, width }: { weeks: readonly TrainingWeek[]; focus: readonly FocusGroup[]; units: ResolvedUnits; width: number }) {
  const t = useTheme();
  const first = weeks[0];
  const last = weeks[weeks.length - 1];
  const sum = (f: (w: TrainingWeek) => number) => weeks.reduce((a, w) => a + f(w), 0);
  const sessions = sum((w) => w.sessions);
  const records = sum((w) => w.records);
  const bars = (f: (w: TrainingWeek) => number) => weeks.map((w) => ({ key: w.to, value: w.sessions ? f(w) : null }));
  return (
    <Section title="Training">
      <StatStrip
        stats={[
          { label: 'Workouts', value: String(sessions) },
          { label: 'Sets', value: String(sum((w) => w.sets)) },
          { label: 'Volume', value: formatStat('load', sum((w) => w.volumeKg), units) },
          { label: 'Duration', value: formatLength(sum((w) => w.durationMs)) },
        ]}
      />
      {sessions === 0 ? (
        <Body tone="muted">No finished workouts in these weeks yet.</Body>
      ) : (
        <>
          <Label>Volume a week</Label>
          <WeekBars
            width={width}
            first={first ? shortDay(first.to) : ''}
            last={last ? shortDay(last.to) : ''}
            bars={bars((w) => w.volumeKg)}
            format={(kg) => formatStat('load', kg, units)}
            summary={`Volume over ${weeks.length} weeks${last?.sessions ? `; last week ${formatStat('load', last.volumeKg, units)}` : ''}`}
          />
          <Label>Sets a week</Label>
          <WeekBars
            width={width}
            height={t.size.chartSmall}
            first={first ? shortDay(first.to) : ''}
            last={last ? shortDay(last.to) : ''}
            bars={bars((w) => w.sets)}
            format={(n) => String(Math.round(n))}
            summary={`Sets over ${weeks.length} weeks, ${sum((w) => w.sets)} in all`}
          />
          <Label>{records ? `${records} ${records === 1 ? 'medal' : 'medals'} in these weeks: ${weeks.filter((w) => w.records).map((w) => `${w.records} in the week to ${shortDay(w.to)}`).join(', ')}.` : 'No medals in these weeks.'}</Label>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Label>Where the work went</Label>
            <InfoButton title="Where the work went" about={[{ text: 'Each set’s volume split over its exercise’s muscles, as on the body map; the longest bar is the most-worked group.' }]} />
          </View>
          <View style={{ gap: t.space.sm }}>
            {focus.map((g) => (
              <TargetBar key={g.groupId} label={g.label} value={g.share} target={focus[0]!.share} text={pct(g.share)} />
            ))}
          </View>
        </>
      )}
    </Section>
  );
});

// ── Body ──────────────────────────────────────────────────────────────────────

/**
 * Body (2.9): the weight trend with its phase marker, rate and cycle shading (the Body screen's own
 * panel), each tracked tape site as a small chart, and the photo days in the range on a timeline.
 */
export const BodyProgress = memo(function BodyProgress({
  body,
  units,
  hide,
  width,
  from,
  to,
  cycleDays,
  phase,
  rateWindow,
  onRateWindow,
  tracked,
  photoDays,
  onPhotos,
}: {
  body: BodyData;
  units: ResolvedUnits;
  hide: boolean;
  width: number;
  from: string;
  to: string;
  cycleDays: readonly string[];
  phase: { from: string; phase: string } | null;
  rateWindow: 14 | 28;
  onRateWindow: (d: 14 | 28) => void;
  tracked: readonly { kind: string; side: string; pose: string }[];
  /** Days with progress photos in the range, newest first. */
  photoDays: readonly string[];
  onPhotos: () => void;
}) {
  const t = useTheme();
  const small = (width - t.space.md) / 2;
  return (
    <Section title="Body">
      <TrendPanel body={body} units={units} hide={hide} width={width} from={from} to={to} cycleDays={cycleDays} phase={phase} rateWindow={rateWindow} onRateWindow={onRateWindow} />
      <Label>Measurements</Label>
      {tracked.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
          {tracked.map((s) => {
            const list = body.measurements.filter((m) => seriesKey(m) === seriesKey(s));
            const last = list[list.length - 1];
            return (
              <View key={seriesKey(s)} style={{ width: small, gap: t.space.xs }}>
                <Label numberOfLines={1}>{siteLabel(s)}</Label>
                <Body>{last ? measurementText(units, s.kind, last.value, hide) : '—'}</Body>
                <TimeChart
                  width={small}
                  height={t.size.chartSmall}
                  from={dayNumber(from)}
                  to={dayNumber(to)}
                  dots={list.map((m) => ({ x: dayNumber(dayOfAt(m.at)), y: m.value }))}
                  line={list.map((m) => ({ x: dayNumber(dayOfAt(m.at)), y: m.value }))}
                  format={(m) => measurementText(units, s.kind, m, hide)}
                  summary={`${siteLabel(s)}: ${list.length} ${list.length === 1 ? 'reading' : 'readings'} in this range${last ? `, latest ${measurementText(units, s.kind, last.value, hide)}` : ''}`}
                />
              </View>
            );
          })}
        </View>
      ) : (
        <Body tone="muted">Pick the sites you track in Profile, Lifestyle.</Body>
      )}
      <PhotoTimeline days={photoDays} from={from} to={to} width={width} onOpen={onPhotos} />
    </Section>
  );
});

/** Photo days as dots on the range's time line; the photos themselves stay behind the photo lock, one tap away. */
function PhotoTimeline({ days, from, to, width, onOpen }: { days: readonly string[]; from: string; to: string; width: number; onOpen: () => void }) {
  const t = useTheme();
  const h = t.size.dot * 3;
  const pad = t.size.dot;
  const span = Math.max(1, dayNumber(to) - dayNumber(from));
  const xOf = (d: string) => pad + ((dayNumber(d) - dayNumber(from)) / span) * (width - pad * 2);
  const summary = days.length ? `Progress photos on ${days.length} ${days.length === 1 ? 'day' : 'days'} in this range, latest ${dayTitle(days[0]!)}` : 'No progress photos in this range';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={summary} onPress={onOpen} style={{ gap: t.space.xs }}>
      <Label>Photos</Label>
      <Svg width={width} height={h}>
        <Line x1={0} y1={h / 2} x2={width} y2={h / 2} stroke={t.colors.line} strokeWidth={t.effects.hairline} />
        {days.map((d) => (
          <Circle key={d} cx={xOf(d)} cy={h / 2} r={t.size.dot / 2} fill={t.colors.accent} />
        ))}
      </Svg>
      <Body tone={days.length ? 'ink' : 'muted'}>{days.length ? `${days.length} photo ${days.length === 1 ? 'day' : 'days'}, latest ${dayTitle(days[0]!)}. Open the timeline.` : 'No photos in this range. Open the timeline.'}</Body>
    </Pressable>
  );
}

// ── Diet ──────────────────────────────────────────────────────────────────────

export interface DietSummary {
  nutrients: { nutrient: string; unit: string; meanTotal: number; reference: number | null; missingShare: number }[];
  weeks: { toDay: string; expenditureJ: number | null; lowJ: number | null; highJ: number | null }[] | null;
}

/**
 * Diet (2.9): each week's intake (complete days, D-7) against its target and the expenditure estimate
 * at the week's end with its range; protein per kg of the trend weight; steps against the step target;
 * nutrient coverage over the complete days against the reference set, with the share of food that had
 * no value (D-8: an unknown is never a zero).
 */
export const DietProgress = memo(function DietProgress({
  weeks,
  summary,
  units,
  hide,
  width,
  stepTarget,
}: {
  weeks: readonly DietWeek[];
  summary: DietSummary;
  units: DietUnits;
  hide: boolean;
  width: number;
  stepTarget: number | null;
}) {
  const t = useTheme();
  const last = weeks[weeks.length - 1];
  const exp = new Map((summary.weeks ?? []).map((w) => [w.toDay, w]));
  const first = weeks[0];
  const counted = weeks.filter((w) => w.intakeJ != null).length;
  const coverage = summary.nutrients.filter((n) => n.unit !== 'J' && n.reference != null);
  return (
    <Section title="Diet">
      <StatStrip
        stats={[
          { label: 'Intake, last week', value: last?.intakeJ != null ? energyText(last.intakeJ, units.energy, hide) : '—' },
          { label: 'Protein per kg', value: hide ? HIDDEN : last?.proteinPerKg != null ? `${Math.round(last.proteinPerKg * 10) / 10} g` : '—' },
          { label: 'Steps a day', value: last?.steps != null ? Math.round(last.steps).toLocaleString('en') : '—' },
        ]}
      />
      {hide ? (
        <Body tone="muted">{`Energy is hidden. ${counted} of ${weeks.length} weeks have complete days.`}</Body>
      ) : (
        <>
          <WeekBars
            width={width}
            first={first ? shortDay(first.to) : ''}
            last={last ? shortDay(last.to) : ''}
            bars={weeks.map((w) => {
              const e = exp.get(w.to);
              return { key: w.to, value: w.intakeJ, low: e?.lowJ ?? null, high: e?.highJ ?? null, marks: [w.targetJ, e?.expenditureJ ?? null] };
            })}
            format={(j) => energyNumber(j, units.energy, false)}
            summary={`Intake over ${weeks.length} weeks, ${counted} with complete days${last?.intakeJ != null ? `; last week ${energyText(last.intakeJ, units.energy, false)} a day` : ''}`}
          />
          <Label>Bars: a day’s intake over each week’s complete days. Solid line: target. Dashed: what you burn, estimated, with its range shaded.</Label>
        </>
      )}
      <Label>Steps</Label>
      <WeekBars
        width={width}
        height={t.size.chartSmall}
        first={first ? shortDay(first.to) : ''}
        last={last ? shortDay(last.to) : ''}
        bars={weeks.map((w) => ({ key: w.to, value: w.steps, marks: [stepTarget] }))}
        format={(n) => Math.round(n).toLocaleString('en')}
        summary={`Steps a day over ${weeks.length} weeks${stepTarget ? `, target ${stepTarget.toLocaleString('en')}` : ''}`}
      />
      <Label>Nutrients against your reference (a day, over complete days)</Label>
      {coverage.length ? (
        <View style={{ gap: t.space.sm }}>
          {coverage.map((n) => {
            const label = NUTRIENTS.find((x) => x.id === n.nutrient)?.label ?? n.nutrient;
            const text = `${nutrientAmount(n.nutrient as NutrientId, n.meanTotal, units, hide)} of ${nutrientAmount(n.nutrient as NutrientId, n.reference!, units, hide)}${n.missingShare > 0 ? ` · ${pct(n.missingShare)} unknown` : ''}`;
            return <TargetBar key={n.nutrient} label={label} value={n.meanTotal} target={n.reference} text={text} />;
          })}
        </View>
      ) : (
        <Body tone="muted">Coverage shows once a day in the range is marked complete.</Body>
      )}
    </Section>
  );
});

// ── Sleep ─────────────────────────────────────────────────────────────────────

/** Sleep (2.9): each week's daily total against the need, efficiency, regularity (how much the midpoint moves) and HRV. */
export const SleepProgress = memo(function SleepProgress({ weeks, needS, width }: { weeks: readonly SleepWeek[]; needS: number | null; width: number }) {
  const t = useTheme();
  const first = weeks[0] ? shortDay(weeks[0].to) : '';
  const last = weeks[weeks.length - 1];
  const end = last ? shortDay(last.to) : '';
  const bars = (pick: (w: SleepWeek) => number | null, mark: number | null = null) => weeks.map((w) => ({ key: w.to, value: pick(w), marks: [mark] }));
  return (
    <Section title="Sleep">
      <StatStrip
        stats={[
          { label: 'Sleep, last week', value: last?.totalSleepS != null ? durationText(last.totalSleepS) : '—' },
          { label: 'Efficiency', value: last?.efficiency != null ? pct(last.efficiency) : '—' },
          { label: 'HRV', value: last?.hrvMs != null ? `${Math.round(last.hrvMs)} ms` : '—' },
        ]}
      />
      <WeekBars width={width} first={first} last={end} bars={bars((w) => w.totalSleepS, needS)} format={(s) => durationText(s)} summary={`Sleep a day over ${weeks.length} weeks${needS ? `, need ${durationText(needS)}` : ''}`} />
      <Label>{needS ? `A day’s sleep each week; the line is your need, ${durationText(needS)}.` : 'A day’s sleep each week. Set your sleep need in Profile, Lifestyle to see it here.'}</Label>
      <Label>Efficiency</Label>
      <WeekBars width={width} height={t.size.chartSmall} first={first} last={end} bars={bars((w) => w.efficiency)} format={pct} summary={`Sleep efficiency over ${weeks.length} weeks`} />
      <Label>Regularity: how much your sleep midpoint moves night to night</Label>
      <WeekBars width={width} height={t.size.chartSmall} first={first} last={end} bars={bars((w) => w.midpointSdMin)} format={(m) => `${Math.round(m)} min`} summary={`Midpoint movement over ${weeks.length} weeks; lower is steadier`} />
      <Label>HRV (RMSSD)</Label>
      {weeks.some((w) => w.hrvMs != null) ? (
        <WeekBars width={width} height={t.size.chartSmall} first={first} last={end} bars={bars((w) => w.hrvMs)} format={(ms) => `${Math.round(ms)} ms`} summary={`HRV over ${weeks.length} weeks`} />
      ) : (
        <Body tone="muted">HRV comes from a watch or ring through your health store.</Body>
      )}
    </Section>
  );
});

// ── Together ──────────────────────────────────────────────────────────────────

/**
 * Together (B-5, S-6): each chosen lift's e1RM over the range above the weight trend on the same days,
 * its strength relative to body weight, and every session's change against the night before as a
 * scatter with counts; the short-against-rested comparison only once each side has enough sessions.
 */
export const TogetherProgress = memo(function TogetherProgress({
  lifts,
  trend,
  units,
  hide,
  width,
  from,
  to,
  perf,
  needS,
  minEach,
  onPick,
}: {
  lifts: readonly LiftView[];
  trend: BodyData['trend'];
  units: ResolvedUnits;
  hide: boolean;
  width: number;
  from: string;
  to: string;
  perf: SleepPerformance;
  needS: number | null;
  /** Sessions each side before the comparison shows (SLEEP.compareMinEach). */
  minEach: number;
  onPick: () => void;
}) {
  const t = useTheme();
  const x0 = dayNumber(from);
  const x1 = dayNumber(to);
  const inRange = (at: string) => {
    const d = dayNumber(dayOfAt(at));
    return d >= x0 && d <= x1;
  };
  const c = perf.comparison;
  return (
    <Section title="Together">
      {lifts.length ? null : <Body tone="muted">Pick the lifts to follow and see them beside your weight and sleep.</Body>}
      {lifts.map((l) => {
        const pts = l.points.filter((p) => inRange(p.at));
        const rel = l.relative.filter((p) => inRange(p.at));
        const lastRel = rel[rel.length - 1];
        return (
          <View key={l.id} style={{ gap: t.space.sm }}>
            <Body weight="700">{l.name}</Body>
            <TimeChart
              width={width}
              from={x0}
              to={x1}
              dots={pts.map((p) => ({ x: dayNumber(dayOfAt(p.at)), y: p.value }))}
              line={pts.map((p) => ({ x: dayNumber(dayOfAt(p.at)), y: p.value }))}
              format={(kg) => formatSI(units.load, kg)}
              summary={`${l.name}: estimated 1-rep max over ${pts.length} sessions in this range${pts.length ? `, latest ${formatSI(units.load, pts[pts.length - 1]!.value)}` : ''}`}
            />
            {hide ? null : (
              <>
                <Label>Weight trend, same days</Label>
                <TimeChart
                  width={width}
                  height={t.size.chartSmall}
                  from={x0}
                  to={x1}
                  dots={[]}
                  line={trend.map((p) => ({ x: dayNumber(p.day), y: p.trendKg }))}
                  format={(kg) => weightText(units, kg, false)}
                  summary={`Weight trend over the same days, ${trend.length} weigh-in days`}
                />
                <Label>{lastRel ? `Relative strength: ${Math.round(lastRel.value * 100) / 100} × body weight (${rel.length} sessions with a weigh-in)` : 'Relative strength needs a weigh-in on or before a session.'}</Label>
                {rel.length > 1 ? (
                  <TimeChart
                    width={width}
                    height={t.size.chartSmall}
                    from={x0}
                    to={x1}
                    dots={rel.map((p) => ({ x: dayNumber(dayOfAt(p.at)), y: p.value }))}
                    line={rel.map((p) => ({ x: dayNumber(dayOfAt(p.at)), y: p.value }))}
                    format={(r) => `${Math.round(r * 100) / 100}×`}
                    summary={`${l.name} relative to body weight over ${rel.length} sessions`}
                  />
                ) : null}
              </>
            )}
          </View>
        );
      })}
      <Chip label={lifts.length ? 'Change lifts' : 'Pick lifts'} glyph="plus" onPress={onPick} />
      {lifts.length ? (
        <View style={{ gap: t.space.sm }}>
          <Label>Each session against the night before</Label>
          <ScatterChart
            width={width}
            points={perf.points.map((p) => ({ key: p.workoutId, x: p.nightS, y: p.change }))}
            xRef={needS}
            yRef={0}
            formatX={(s) => durationText(s)}
            formatY={signedPct}
            summary={`${perf.points.length} sessions with sleep the night before; each is the change in your chosen lifts against their previous session`}
          />
          <Body>
            {c
              ? `After nights short of your need, sessions averaged ${signedPct(c.short.mean)} (${c.short.n} sessions); after the rest, ${signedPct(c.rested.mean)} (${c.rested.n} sessions). A pattern, not proof.`
              : needS == null
                ? 'Set your sleep need in Profile, Lifestyle to compare short nights with the rest.'
                : `A comparison shows once there are ${minEach} sessions after short nights and ${minEach} after the rest (${perf.points.length} so far).`}
          </Body>
        </View>
      ) : null}
    </Section>
  );
});
