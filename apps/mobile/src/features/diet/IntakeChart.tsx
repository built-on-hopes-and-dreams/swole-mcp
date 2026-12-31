import { useWindowDimensions, View } from 'react-native';
import { UNITS, type CommandOutput } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { TargetBar } from '../../ui/TargetBar';
import { TargetRing } from '../../ui/TargetRing';
import { Display, Label } from '../../ui/Text';
import { atLeast, energyNumber, grams, HIDDEN, PARTLY_LISTED, type DietUnits } from './format';

export type FoodDay = CommandOutput<'get_day'>;

/** The narrowest screen, in dp of its own text size, with room for the bars beside the ring. */
const BESIDE_FROM = 250;

const BARS = [
  { id: 'protein_g', label: 'Protein', goal: 'proteinG' },
  { id: 'carbohydrate_g', label: 'Carbs', goal: 'carbohydrateG' },
  { id: 'fat_g', label: 'Fat', goal: 'fatG' },
  { id: 'fibre_g', label: 'Fibre', goal: 'fibreG' },
] as const;

/**
 * What a day's food comes to, drawn (the Lifestyle card and the Food day): energy as a ring, protein, carbs, fat and
 * fibre as bars, each against the day's target. Without targets the ring is an empty track and the bars compare the
 * amounts with each other. That a food listed no value for one of them is said once, in words, under them all (principle 3),
 * as in the nutrient groups; hide numbers hides energy (X-6).
 */
export function IntakeChart({ day, units, hide }: { day: FoodDay; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  const { width, fontScale } = useWindowDimensions();
  // With large text the bars need the card's whole width, so the ring stands over them.
  const beside = width / fontScale >= BESIDE_FROM;
  const of = (id: string) => day.totals.find((x) => x.nutrient === id)!;
  const target = day.target;
  const energy = of('energy_j');
  const share = target && target.energyJ > 0 ? energy.total / target.energyJ : null;
  const unit = UNITS[units.energy].symbol;
  const eaten = energyNumber(energy.total, units.energy, false);
  const shown = hide ? HIDDEN : eaten;
  const partly = (!hide && energy.missing > 0) || BARS.some((b) => of(b.id).missing > 0);
  const goal = target ? energyNumber(target.energyJ, units.energy, false) : null;
  const above = !hide && share != null && share > 1;
  const most = Math.max(...BARS.map((b) => of(b.id).total));
  return (
    <View style={{ gap: t.space.sm }}>
    <View style={{ flexDirection: beside ? 'row' : 'column', alignItems: 'center', gap: beside ? t.space.lg : t.space.md }}>
      <TargetRing share={hide ? null : share} size={t.size.ring} accessibilityLabel={hide ? 'Energy hidden' : `Energy ${atLeast(eaten, energy.missing)} ${unit}${goal ? ` of ${goal}` : ''}${above ? ', above target' : ''}`}>
        {/* As wide as the ring is open where its second line stands. */}
        <View style={{ width: t.size.ring * 0.74, alignItems: 'center' }}>
          <Display size={shown.length >= t.type.ring.longFrom ? t.type.ring.longSize : t.type.ring.size} tabular maxFontSizeMultiplier={FIXED_TEXT_MAX}>
            {shown}
          </Display>
          <Label numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ maxWidth: '100%' }} tone={above ? 'accent' : 'muted'}>
            {hide ? 'hidden' : goal ? `of ${goal} ${unit}` : unit}
          </Label>
        </View>
      </TargetRing>
      <View style={{ flex: beside ? 1 : undefined, alignSelf: beside ? 'center' : 'stretch', gap: t.space.sm }}>
        {BARS.map((b) => {
          const x = of(b.id);
          const aim = target?.[b.goal] || null;
          const amount = grams(x.total).replace(' g', '');
          const rest = aim ? ` / ${grams(aim)}` : ' g';
          return <TargetBar key={b.id} label={b.label} value={x.total} target={aim} most={most} text={`${amount}${rest}`} says={atLeast(`${amount}${rest}`, x.missing)} />;
        })}
      </View>
    </View>
    {partly ? <Label>{PARTLY_LISTED}</Label> : null}
    </View>
  );
}
