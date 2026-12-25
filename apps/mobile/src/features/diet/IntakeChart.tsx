import { View } from 'react-native';
import { UNITS, type CommandOutput } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { TargetBar } from '../../ui/TargetBar';
import { TargetRing } from '../../ui/TargetRing';
import { Display, Label } from '../../ui/Text';
import { atLeast, energyNumber, grams, HIDDEN, type DietUnits } from './format';

export type FoodDay = CommandOutput<'get_day'>;

const BARS = [
  { id: 'protein_g', label: 'Protein', goal: 'proteinG' },
  { id: 'carbohydrate_g', label: 'Carbs', goal: 'carbohydrateG' },
  { id: 'fat_g', label: 'Fat', goal: 'fatG' },
  { id: 'fibre_g', label: 'Fibre', goal: 'fibreG' },
] as const;

/**
 * What a day's food comes to, drawn (the Lifestyle card and the Food day): energy as a ring, protein, carbs, fat and
 * fibre as bars, each against the day's target. Without targets the ring is an empty track and the bars compare the
 * amounts with each other. A total with entries that list no value says "at least" (principle 3); hide numbers hides
 * energy (X-6).
 */
export function IntakeChart({ day, units, hide }: { day: FoodDay; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  const of = (id: string) => day.totals.find((x) => x.nutrient === id)!;
  const target = day.target;
  const energy = of('energy_j');
  const share = target && target.energyJ > 0 ? energy.total / target.energyJ : null;
  const unit = UNITS[units.energy].symbol;
  const shown = hide ? HIDDEN : atLeast(energyNumber(energy.total, units.energy, false), energy.missing);
  const goal = target ? energyNumber(target.energyJ, units.energy, false) : null;
  const above = !hide && share != null && share > 1;
  const most = Math.max(...BARS.map((b) => of(b.id).total));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.lg }}>
      <TargetRing share={hide ? null : share} size={t.size.ring} accessibilityLabel={hide ? 'Energy hidden' : `Energy ${shown} ${unit}${goal ? ` of ${goal}` : ''}${above ? ', above target' : ''}`}>
        <Display size={shown.length >= t.type.ring.longFrom ? t.type.ring.longSize : t.type.ring.size} tabular>
          {shown}
        </Display>
        <Label tone={above ? 'accent' : 'muted'}>{hide ? 'hidden' : goal ? `of ${goal} ${unit}` : unit}</Label>
      </TargetRing>
      <View style={{ flex: 1, gap: t.space.sm + t.space.xs }}>
        {BARS.map((b) => {
          const x = of(b.id);
          const aim = target?.[b.goal] || null;
          const amount = aim ? `${grams(x.total).replace(' g', '')} / ${grams(aim)}` : grams(x.total);
          return <TargetBar key={b.id} label={b.label} value={x.total} target={aim} most={most} text={atLeast(amount, x.missing)} />;
        })}
      </View>
    </View>
  );
}
