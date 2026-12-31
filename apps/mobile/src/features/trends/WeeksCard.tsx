import { memo, useState } from 'react';
import { View } from 'react-native';
import type { Week } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { InfoButton } from '../../ui/InfoButton';
import { useCardWidth } from '../../ui/page';
import { StatStrip } from '../../ui/StatStrip';
import { LineKey } from '../../ui/LineKey';
import { Label } from '../../ui/Text';
import { WeekBars, type WeekBar } from '../../ui/WeekBars';
import { weekText } from './range';
import { shortDate } from '../../lib/dates';

/** One figure over the weeks: what it came to over the whole range, and each week's own. */
export interface WeekMetric {
  label: string;
  /** Over the whole range. */
  value: string;
  /** Each week's, in the weeks' order; null where the week has none. */
  weeks: readonly (number | null)[];
  format: (v: number) => string;
  /** What a week with none says ("No workouts", "No complete days"). */
  none: string;
  /** More on one week, after its figure ("2 PRs", "target 2,600 kcal"). */
  more?: (i: number) => string | null;
  /** An estimate's range behind each bar. */
  bands?: readonly ({ low: number; high: number } | null)[];
  /** Up to two marks across each column: the first solid, the second dashed. */
  marks?: readonly (readonly (number | null)[])[];
  /** More on the whole range, beside its days ("5 PRs"). */
  note?: string;
  /** What the marks are, under the chart. */
  legend?: { solid?: string | null; dashed?: string | null };
  /** What the figure means, behind an ⓘ. */
  about?: string;
}

/**
 * Weeks of anything, on one card and one chart: the figures over the whole range stand two and two, the one tapped is drawn week by week
 * over the card's full width, and the bar tapped says its week in words over the chart. Until one is, that line has the range's days, so
 * no figure is said twice. Training, food, sleep and steps all show their weeks this way. At least one figure has a week with a value: a page
 * says in a line that there is nothing.
 */
export const WeeksCard = memo(function WeeksCard({ weeks, metrics: all }: { weeks: readonly Week[]; metrics: readonly WeekMetric[] }) {
  const t = useTheme();
  const width = useCardWidth();
  const [label, setLabel] = useState<string | null>(null);
  const [week, setWeek] = useState<string | null>(null);
  // A figure no week has would be a chart with nothing in it.
  const metrics = all.filter((x) => x.weeks.some((v) => v != null));
  const m = metrics.find((x) => x.label === label) ?? metrics[0]!;
  const last = weeks.length - 1;
  const at = weeks.findIndex((w) => w.to === week);
  const name = (i: number) => (i === last ? 'Last 7 days' : weekText(weeks[i]!));
  const says = (i: number) => {
    const v = m.weeks[i];
    return [v == null ? m.none : m.format(v), m.more?.(i)].filter(Boolean).join(' · ');
  };
  const bars: WeekBar[] = weeks.map((w, i) => ({ key: w.to, from: shortDate(w.from), value: m.weeks[i] ?? null, low: m.bands?.[i]?.low, high: m.bands?.[i]?.high, marks: m.marks?.[i], says: `${name(i)}, ${says(i)}` }));
  return (
    <Card gap="md">
      <StatStrip columns={2} stats={metrics.map(({ label: l, value }) => ({ label: l, value }))} {...(metrics.length > 1 ? { picked: m.label, onPick: setLabel } : {})} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: t.space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Label>{at < 0 ? weekText({ from: weeks[0]!.from, to: weeks[last]!.to }) : name(at)}</Label>
          {m.about ? <InfoButton title={m.label} about={[{ text: m.about }]} /> : null}
        </View>
        {at < 0 ? m.note ? <Label>{m.note}</Label> : null : <Label tone="ink" style={{ fontWeight: '700' }}>{says(at)}</Label>}
      </View>
      <WeekBars width={width} label={`${m.label} by week`} bars={bars} selected={at < 0 ? null : weeks[at]!.to} onSelect={(to) => setWeek(to === week ? null : to)} />
      <LineKey {...m.legend} />
    </Card>
  );
});
