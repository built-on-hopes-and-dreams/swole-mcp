/**
 * Food and steps over weeks (lifestyle 2.9): each figure is get_nutrition_summary's or the shared weekly functions'
 * over it. Hide numbers (X-6) hides energy and protein per kg; protein in grams and steps stay.
 */
import { memo } from 'react';
import { View } from 'react-native';
import { groupNutrients, type DietWeek } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { SectionTitle } from '../../ui/SectionTitle';
import { TargetBar } from '../../ui/TargetBar';
import { Body, Label } from '../../ui/Text';
import { WeeksCard, type WeekMetric } from '../trends/WeeksCard';
import { energyNumber, energyText, grams, nutrientAmount, type DietUnits } from './format';

export interface DietSummary {
  nutrients: { nutrient: string; unit: string; meanTotal: number; reference: number | null; missingShare: number }[];
  weeks: { toDay: string; expenditureJ: number | null; lowJ: number | null; highJ: number | null }[] | null;
}

const perKg = (g: number) => `${Math.round(g * 10) / 10} g`;

/**
 * Intake of the complete days (D-7) against its target and the expenditure estimate with its range, protein, and
 * nutrients against the reference set with the share of food that lists no value (D-8: an unknown is never a zero).
 * `whole`: the range as one week, for the figures over all of it.
 */
export const FoodTrends = memo(function FoodTrends({ weeks, whole, summary, units, hide }: { weeks: readonly DietWeek[]; whole: DietWeek; summary: DietSummary; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  if (!whole.completeDays) return <Body tone="muted">Days you mark complete in Food show here.</Body>;
  const spent = new Map((summary.weeks ?? []).map((w) => [w.toDay, w]));
  const energy: WeekMetric = {
    label: 'Eaten a day',
    value: energyText(whole.intakeJ!, units.energy, false),
    weeks: weeks.map((w) => w.intakeJ),
    format: (j) => energyNumber(j, units.energy, false),
    more: (i) => (weeks[i]!.targetJ != null ? `target ${energyNumber(weeks[i]!.targetJ!, units.energy, false)}` : null),
    marks: weeks.map((w) => [w.targetJ, spent.get(w.to)?.expenditureJ ?? null]),
    bands: weeks.map((w) => {
      const e = spent.get(w.to);
      return e?.lowJ != null && e.highJ != null ? { low: e.lowJ, high: e.highJ } : null;
    }),
    legend: [weeks.some((w) => w.targetJ != null) ? 'Line: target' : null, [...spent.values()].some((e) => e.expenditureJ != null) ? 'Dashed: burned, estimated' : null].filter(Boolean).join(' · ') || undefined,
    none: 'No complete days',
    about: 'The average of the days you marked complete.',
  };
  const protein: WeekMetric = { label: 'Protein a day', value: grams(whole.proteinG!), weeks: weeks.map((w) => w.proteinG), format: grams, none: 'No complete days' };
  const ratio: WeekMetric = { label: 'Protein per kg', value: whole.proteinPerKg != null ? perKg(whole.proteinPerKg) : '—', weeks: weeks.map((w) => w.proteinPerKg), format: perKg, none: 'Needs complete days and a weigh-in', about: 'Protein a day for each kg of your weight trend.' };
  const wanted = summary.nutrients.filter((n) => n.unit !== 'J' && n.reference != null);
  // A nutrient that nothing eaten lists is unknown, and a bar at zero would say none was eaten (D-8).
  const coverage = wanted.filter((n) => n.missingShare < 1);
  const unlisted = wanted.length - coverage.length;
  return (
    <View style={{ gap: t.space.xl }}>
      <WeeksCard weeks={weeks} metrics={hide ? [protein] : [energy, protein, ratio]} />
      {coverage.length ? (
        <View style={{ gap: t.space.md }}>
          <SectionTitle title="Nutrients" detail={`A day, over ${whole.completeDays} complete ${whole.completeDays === 1 ? 'day' : 'days'}`} about="Your average against the reference for your age and sex. Unknown: the share of what you ate that lists no value for it." />
          <Card gap="md">
            {groupNutrients(coverage.map((n) => n.nutrient)).map((g) => (
              <View key={g.id} style={{ gap: t.space.md }}>
                <Label accessibilityRole="header">{g.label}</Label>
                {g.nutrients.map(({ id, label }) => {
                  const n = coverage.find((x) => x.nutrient === id)!;
                  const unknown = n.missingShare > 0 ? `, ${Math.round(n.missingShare * 100)}% unknown` : '';
                  return <TargetBar key={id} label={label} value={n.meanTotal} target={n.reference} text={`${nutrientAmount(id, n.meanTotal, units, hide)} / ${nutrientAmount(id, n.reference!, units, hide)}${unknown}`} />;
                })}
              </View>
            ))}
            {unlisted ? <Label>{`${unlisted} more ${unlisted === 1 ? 'is' : 'are'} not listed by anything you ate`}</Label> : null}
          </Card>
        </View>
      ) : null}
    </View>
  );
});

const stepsText = (n: number) => Math.round(n).toLocaleString('en');

/** Steps a day by week against the step target (X-12), of the whole days with a count. */
export const StepsTrend = memo(function StepsTrend({ weeks, whole, target }: { weeks: readonly DietWeek[]; whole: DietWeek; target: number | null }) {
  if (whole.steps == null) return <Body tone="muted">Your first whole day of steps shows here</Body>;
  return (
    <WeeksCard
      weeks={weeks}
      metrics={[
        {
          label: 'Steps a day',
          value: stepsText(whole.steps),
          weeks: weeks.map((w) => w.steps),
          format: stepsText,
          none: 'No steps',
          marks: weeks.map(() => [target]),
          legend: target ? `Line: target, ${stepsText(target)}` : undefined,
        },
      ]}
    />
  );
});
