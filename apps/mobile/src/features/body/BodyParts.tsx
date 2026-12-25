/**
 * The Body screen's parts (lifestyle B-1, B-3, B-7, 2.7, 2.10), drawn from `list_body` so every
 * figure is the shared handler's: the trend and its weekly rate with the range, the change over the
 * current phase, body fat by method with lean and fat mass derived from the same day's weigh-in,
 * the US Navy estimate (saved only when the user asks), imported composition, and the latest tape
 * reading of each tracked site. Pure props in, so render tests draw them from a real engine.
 */
import { memo, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { BODY_FAT_METHODS, COMPOSITION_KINDS, DAY_MS, composition, dayNumber, formatSI, type CommandOutput, type ResolvedUnits } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { clockOf } from '../lifestyle/time';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { GhostButton } from '../../ui/Button';
import { StatStrip } from '../../ui/StatStrip';
import { TimeChart } from '../../ui/TimeChart';
import { Body, Kicker, Label } from '../../ui/Text';
import type { Reading, Series } from './rounds';
import { AgentRow } from '../live/AgentRow';
import { dayInWords, dayTitle } from '../diet/days';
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
  // The change over the current phase: the trend now minus the trend when the phase began.
  const phaseChange = useMemo(() => {
    if (!phase || !body.trend.length) return null;
    const before = [...body.trend].filter((p) => p.day <= phase.from).pop();
    return before && last ? last.trendKg - before.trendKg : null;
  }, [phase, body.trend, last]);
  const dots = body.trend.map((p) => ({ x: dayNumber(p.day), y: p.massKg }));
  const line = body.trend.map((p) => ({ x: dayNumber(p.day), y: p.trendKg }));
  const pickedDay = picked != null ? body.trend.find((p) => dayNumber(p.day) === picked) : null;
  const summary = last
    ? `Weight trend ${weightText(units, last.trendKg, hide)}${body.rate ? `, ${directionWord(body.rate)}` : ''}, ${body.trend.length} weigh-in days`
    : 'No weigh-ins in this range';
  return (
    <View style={{ gap: t.space.md }}>
      <StatStrip
        stats={[
          { label: 'Trend', value: last ? weightText(units, last.trendKg, hide) : '—' },
          { label: 'A week', value: rate?.value ?? '—' },
          { label: phase ? `Since ${PHASE_LABEL[phase.phase] ?? phase.phase}` : 'In range', value: phaseChange != null ? changeText(units, phaseChange, hide) : body.trendChangeKg != null ? changeText(units, body.trendChangeKg, hide) : '—' },
        ]}
      />
      {rate ? <Label>{`Rate over ${body.rate!.windowDays} days: ${rate.range}`}</Label> : <Label>{`A rate needs weigh-ins on a few days in the last ${rateWindow}.`}</Label>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        <Chip label="14-day rate" active={rateWindow === 14} onPress={() => onRateWindow(14)} />
        <Chip label="28-day rate" active={rateWindow === 28} onPress={() => onRateWindow(28)} />
      </View>
      {hide ? (
        <Body tone="muted">{last ? `Trend ${body.rate ? directionWord(body.rate) : 'shown when there is a rate'}. Weights are hidden.` : 'No weigh-ins in this range.'}</Body>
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
      {pickedDay && !hide ? <Label tone="ink">{`${dayTitle(pickedDay.day)}: ${weightText(units, pickedDay.massKg, false)}, trend ${weightText(units, pickedDay.trendKg, false)}`}</Label> : null}
      {cycleDays.length && !hide ? <Label>Shaded days are marked period days.</Label> : null}
    </View>
  );
});

/** The weigh-ins in the range, newest first; each opens the weigh-in sheet. */
export const WeighInList = memo(function WeighInList({ body, units, hide, onOpen, limit }: { body: BodyData; units: ResolvedUnits; hide: boolean; onOpen: (id: string) => void; limit: number }) {
  const clock = useClock();
  const t = useTheme();
  const rows = [...body.weighIns].reverse().slice(0, limit);
  if (!rows.length) return <Body tone="muted">No weigh-ins yet.</Body>;
  return (
    <View>
      {rows.map((w) => (
        <AgentRow key={w.id} root="body_measurements" id={w.id}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${dayTitle(dayOfAt(w.at))} ${clock(clockOf(w.at))}, ${weightText(units, w.massKg, hide)}`}
            onPress={() => onOpen(w.id)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, paddingVertical: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}
          >
            <View style={{ flex: 1 }}>
              <Body weight="500">{weightText(units, w.massKg, hide)}</Body>
              {w.note ? <Label numberOfLines={1}>{w.note}</Label> : null}
            </View>
            <Label>{`${dayTitle(dayOfAt(w.at))} · ${clock(clockOf(w.at))}`}</Label>
          </Pressable>
        </AgentRow>
      ))}
    </View>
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
      ) : (
        <Body tone="muted">No body-fat readings in this range.</Body>
      )}
      {latest ? <Label>{derived ? `Lean and fat mass are worked out from ${dayInWords(dayOfAt(latest.at))}'s weigh-in.` : 'Lean and fat mass need a weigh-in on the day of the reading.'}</Label> : null}
      {methods.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Method">
          {methods.map((m) => (
            <Chip key={m} label={METHOD_LABEL[m] ?? m} active={shown === m} onPress={() => setMethod(m)} />
          ))}
        </View>
      ) : null}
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
      {body.navyEstimate ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
          <View style={{ flex: 1, gap: t.space.xs }}>
            <Body weight="500">{`US Navy estimate: ${percentText(body.navyEstimate.fraction, hide)}`}</Body>
            <Label>An estimate from your neck, waist{body.navyEstimate.basis === 'female' ? ', hips' : ''} and height, not a measurement.</Label>
          </View>
          <GhostButton label="Save estimate" tone="accent" onPress={() => onSaveEstimate(body.navyEstimate!.fraction)} />
        </View>
      ) : null}
      {imported.length ? (
        <View style={{ gap: t.space.xs }}>
          <Kicker tone="muted">From your scale</Kicker>
          {imported.map(({ kind, last }) => (
            <View key={kind.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Label>{COMPOSITION_LABEL[kind.id]}</Label>
              <Body>{kind.quantity === 'power' ? (hide ? HIDDEN : `${formatSI(units.energy, (last!.value * DAY_MS) / 1000)} a day`) : weightText(units, last!.value, hide)}</Body>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
});

const COMPOSITION_LABEL: Record<string, string> = { lean_mass: 'Lean mass', bone_mass: 'Bone mass', body_water: 'Body water', bmr: 'Resting energy (BMR)' };

/** The latest reading of each tracked site with its change since the one before (B-2). */
export const MeasurementsPanel = memo(function MeasurementsPanel({
  series,
  latest,
  units,
  hide,
  due,
  onOpen,
}: {
  /** Weight, height and the tracked sites, in order. */
  series: readonly Series[];
  /** Each series' latest reading and the one before it (useLatestReadings). */
  latest: ReadonlyMap<string, readonly Reading[]>;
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
      {due ? <Label tone="ink">{due}</Label> : null}
      {series.map((s) => {
        const [last, prev] = latest.get(seriesKey(s)) ?? [];
        const moved = last && prev && last.value !== prev.value && !(hide && s.kind === 'weight') ? movedText(units, s.kind, last.value - prev.value) : null;
        const value = last ? `${measurementText(units, s.kind, last.value, hide)}${moved ? `  (${moved})` : ''}` : '—';
        return (
          <AgentRow key={seriesKey(s)} root="body_measurements" id={last?.id ?? null}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${siteLabel(s)}, ${value}`}
              disabled={!last}
              onPress={() => last && onOpen(last.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: 44, paddingVertical: t.space.xs, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}
            >
              <Label style={{ flex: 1 }}>{siteLabel(s)}</Label>
              <Body style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Body>
            </Pressable>
          </AgentRow>
        );
      })}
    </View>
  );
});
