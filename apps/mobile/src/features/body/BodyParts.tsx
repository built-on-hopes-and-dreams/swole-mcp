/**
 * The Body screen's parts (lifestyle B-1, B-3, B-7, 2.7, 2.10), drawn from `list_body` so every
 * figure is the shared handler's: the trend and its weekly rate with the range, the change over the
 * current phase, body fat by method with lean and fat mass derived from the same day's weigh-in,
 * the US Navy estimate (saved only when the user asks), imported composition, and the latest tape
 * reading of each tracked site. Pure props in, so render tests draw them from a real engine.
 */
import { memo, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { BODY_FAT_METHODS, COMPOSITION_KINDS, DAY_MS, composition, dayNumber, formatSI, trendChange, type CommandOutput, type ResolvedUnits } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { clockOf } from '../lifestyle/time';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { NavList, NavRow } from '../../ui/NavRow';
import { Section } from '../../ui/Section';
import { Segmented } from '../../ui/Segmented';
import { Chip } from '../../ui/Chip';
import { Sparkline } from '../../ui/Sparkline';
import { StatStrip } from '../../ui/StatStrip';
import { TimeChart } from '../../ui/TimeChart';
import { Body, Label } from '../../ui/Text';
import type { Reading, Series } from './rounds';
import { AgentRow } from '../live/AgentRow';
import { dayTitle } from '../diet/days';
import { HIDDEN, METHOD_LABEL, dayOfAt, changeText, directionWord, measurementText, movedText, percentText, rateText, seriesKey, siteLabel, weightText } from './format';

export type BodyData = CommandOutput<'list_body'>;

const PHASE_LABEL: Record<string, string> = { cut: 'cut', maintain: 'maintenance', gain: 'gain' };

/** B-1: the trend weight, its weekly rate with its range, the change over the phase, and the chart. */
export const TrendPanel = memo(function TrendPanel({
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
}) {
  const t = useTheme();
  const [picked, setPicked] = useState<number | null>(null);
  const last = body.trend[body.trend.length - 1] ?? null;
  const rate = body.rate ? rateText(units, body.rate, hide) : null;
  // The change since the phase began, when the range reaches back to it; else the change over the range, and it says so.
  const since = phase && phase.from >= from ? phase : null;
  const change = since ? trendChange(body.trend, since.from) : body.trendChangeKg;
  const dots = body.trend.map((p) => ({ x: dayNumber(p.day), y: p.massKg }));
  const line = body.trend.map((p) => ({ x: dayNumber(p.day), y: p.trendKg }));
  const pickedDay = picked != null ? body.trend.find((p) => dayNumber(p.day) === picked) : null;
  if (!last) return <Body tone="muted">No weigh-ins in this range</Body>;
  const summary = `Weight trend ${weightText(units, last.trendKg, hide)}${body.rate ? `, ${directionWord(body.rate)}` : ''}, ${body.trend.length} weigh-in days`;
  return (
    <Card gap="md">
      <StatStrip
        stats={[
          { label: 'Trend', value: weightText(units, last.trendKg, hide) },
          { label: 'A week', value: rate?.value ?? '—' },
          { label: since ? `Since ${PHASE_LABEL[since.phase] ?? since.phase}` : 'In range', value: change != null ? changeText(units, change, hide) : '—' },
        ]}
      />
      {rate ? <Label>{`Rate over ${body.rate!.windowDays} days: ${rate.range}`}</Label> : null}
      <Segmented
        inCard
        label="Rate over"
        options={[
          { value: 14, label: '14-day rate' },
          { value: 28, label: '28-day rate' },
        ]}
        value={rateWindow}
        onChange={onRateWindow}
      />
      {hide ? (
        <Body tone="muted">{`Trend ${body.rate ? directionWord(body.rate) : 'shown when there is a rate'}. Weights are hidden.`}</Body>
      ) : (
        <TimeChart
          width={width}
          from={dayNumber(from)}
          to={dayNumber(to)}
          dots={dots}
          line={line}
          shade={cycleDays.map(dayNumber)}
          marker={phase ? dayNumber(phase.from) : null}
          selected={picked}
          onSelect={setPicked}
          format={(kg) => formatSI(units.body_mass, kg)}
          summary={summary}
        />
      )}
      {pickedDay && !hide ? <Label tone="ink">{`${dayTitle(pickedDay.day)}: ${weightText(units, pickedDay.massKg, false, true)}, trend ${weightText(units, pickedDay.trendKg, false)}`}</Label> : null}
      {cycleDays.length && !hide ? <Label>Shaded: period days</Label> : null}
    </Card>
  );
});

/** The weigh-ins in the range, newest first; each opens the weigh-in sheet. */
export const WeighInList = memo(function WeighInList({ body, units, hide, onOpen, onAll, limit }: { body: BodyData; units: ResolvedUnits; hide: boolean; onOpen: (id: string) => void; onAll: () => void; limit: number }) {
  const clock = useClock();
  const rows = [...body.weighIns].reverse().slice(0, limit);
  if (!rows.length) return <Body tone="muted">No weigh-ins yet</Body>;
  return (
    <NavList>
      {rows.map((w) => (
        <AgentRow key={w.id} root="body_measurements" id={w.id}>
          <NavRow title={weightText(units, w.massKg, hide, true)} detail={w.note || undefined} onPress={() => onOpen(w.id)} value={dayTitle(dayOfAt(w.at))} valueDetail={clock(clockOf(w.at))} />
        </AgentRow>
      ))}
      {body.weighIns.length > limit ? <NavRow title={`All ${body.weighIns.length} weigh-ins`} tone="accent" onPress={onAll} /> : null}
    </NavList>
  );
});

/**
 * B-3: body fat by method (methods disagree by several points, so the chart shows one at a time),
 * lean and fat mass derived from the weigh-in of the same day, the Navy estimate with "Save estimate",
 * and imported composition.
 */
export const BodyFatPanel = memo(function BodyFatPanel({
  body,
  units,
  hide,
  width,
  from,
  to,
  onSaveEstimate,
  onOpen,
}: {
  body: BodyData;
  units: ResolvedUnits;
  hide: boolean;
  width: number;
  from: string;
  to: string;
  onSaveEstimate: (fraction: number) => void;
  onOpen: (id: string) => void;
}) {
  const t = useTheme();
  const methods = BODY_FAT_METHODS.filter((m) => body.bodyFat.some((b) => b.method === m));
  const [method, setMethod] = useState<string | null>(null);
  const shown = method && methods.includes(method as (typeof methods)[number]) ? method : (methods[methods.length - 1] ?? null);
  const series = body.bodyFat.filter((b) => b.method === shown);
  const latest = body.bodyFat[body.bodyFat.length - 1] ?? null;
  // Lean and fat mass: the reading's weight is the weigh-in of the same day, else none (2.7).
  const derived = useMemo(() => {
    if (!latest) return null;
    const day = dayOfAt(latest.at);
    const w = body.weighIns.find((x) => dayOfAt(x.at) === day);
    return w ? composition(w.massKg, latest.fraction) : null;
  }, [latest, body.weighIns]);
  const imported = COMPOSITION_KINDS.map((k) => ({ kind: k, last: [...body.composition].reverse().find((c) => c.kind === k.id) ?? null })).filter((x) => x.last);
  return (
    <View style={{ gap: t.space.md }}>
      {latest ? (
        <Card gap="md">
          <AgentRow root="body_fat_readings" id={latest.id}>
          <Pressable accessibilityRole="button" onPress={() => onOpen(latest.id)}>
            <StatStrip
              stats={[
                { label: METHOD_LABEL[latest.method] ?? latest.method, value: percentText(latest.fraction, hide) },
                { label: 'Lean mass', value: derived ? weightText(units, derived.leanKg, hide) : '—' },
                { label: 'Fat mass', value: derived ? weightText(units, derived.fatKg, hide) : '—' },
              ]}
            />
          </Pressable>
          </AgentRow>
          {methods.length > 1 ? <Segmented inCard label="Method" options={methods.map((m) => ({ value: m as string, label: METHOD_LABEL[m] ?? m }))} value={shown!} onChange={setMethod} /> : null}
          {series.length > 1 && !hide ? (
            <TimeChart
              width={width}
              from={dayNumber(from)}
              to={dayNumber(to)}
              dots={series.map((b) => ({ x: dayNumber(dayOfAt(b.at)), y: b.fraction }))}
              line={series.map((b) => ({ x: dayNumber(dayOfAt(b.at)), y: b.fraction }))}
              format={(f) => percentText(f, false)}
              summary={`Body fat by ${METHOD_LABEL[shown!] ?? shown}, ${series.length} readings`}
            />
          ) : null}
        </Card>
      ) : (
        <Body tone="muted">No body-fat readings in this range</Body>
      )}
      {body.navyEstimate ? (
        <NavList>
          <NavRow title="US Navy estimate" detail={percentText(body.navyEstimate.fraction, hide)} endFilled end={<Chip label="Save" accessibilityLabel="Save the estimate" onPress={() => onSaveEstimate(body.navyEstimate!.fraction)} />} />
        </NavList>
      ) : null}
      {imported.length ? (
        <Section title="From your scale">
          {imported.map(({ kind, last }) => (
            <NavRow key={kind.id} title={COMPOSITION_LABEL[kind.id]!} value={kind.quantity === 'power' ? (hide ? HIDDEN : `${formatSI(units.energy, (last!.value * DAY_MS) / 1000)} a day`) : weightText(units, last!.value, hide)} />
          ))}
        </Section>
      ) : null}
    </View>
  );
});

const COMPOSITION_LABEL: Record<string, string> = { lean_mass: 'Lean mass', bone_mass: 'Bone mass', body_water: 'Body water', bmr: 'Resting energy (BMR)' };

/** The latest reading of each tracked site with its change since the one before (B-2). */
export const MeasurementsPanel = memo(function MeasurementsPanel({
  series,
  latest,
  range,
  units,
  hide,
  due,
  onOpen,
}: {
  /** Weight, height and the tracked sites, in order. */
  series: readonly Series[];
  /** Each series' latest reading and the one before it (useLatestReadings). */
  latest: ReadonlyMap<string, readonly Reading[]>;
  /** The readings in the range shown, oldest first: each row's line. */
  range: BodyData['measurements'];
  units: ResolvedUnits;
  hide: boolean;
  /** "Next round due in 3 days" when a cadence is set, else null. */
  due: string | null;
  /** Opens a reading, to correct or delete it. */
  onOpen: (id: string) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      {due ? <Label>{due}</Label> : null}
      <NavList>
      {series.map((s) => {
        const [last, prev] = latest.get(seriesKey(s)) ?? [];
        const values = range.filter((m) => seriesKey(m) === seriesKey(s)).map((m) => m.value);
        const moved = last && prev && last.value !== prev.value && !(hide && s.kind === 'weight') ? movedText(units, s.kind, last.value - prev.value) : null;
        return (
          <AgentRow key={seriesKey(s)} root="body_measurements" id={last?.id ?? null}>
            <NavRow
              title={siteLabel(s)}
              detail={moved ?? undefined}
              onPress={last ? () => onOpen(last.id) : undefined}
              value={last ? measurementText(units, s.kind, last.value, hide) : '—'}
              accessory={s.kind !== 'weight' && values.length > 1 ? <Sparkline values={values} width={t.size.rowTrend.width} height={t.size.rowTrend.height} /> : undefined}
            />
          </AgentRow>
        );
      })}
      </NavList>
    </View>
  );
});
