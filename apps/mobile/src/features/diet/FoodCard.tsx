import { memo } from 'react';
import { Pressable, View } from 'react-native';
import type { CommandOutput } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { TextButton } from '../../ui/TextButton';
import { TargetBar } from '../../ui/TargetBar';
import { TargetRing } from '../../ui/TargetRing';
import { Display, Kicker, Label } from '../../ui/Text';
import { atLeast, energyNumber, grams, HIDDEN, waterText, type DietUnits } from './format';
import { UNITS } from '@swole/shared';

export type FoodDay = CommandOutput<'get_day'>;

const total = (day: FoodDay, id: string) => day.totals.find((t) => t.nutrient === id)!;
const RING = 120;

/**
 * Today's food at a glance (lifestyle 2.10 Lifestyle tab): energy against the day's target as a ring,
 * protein, carbohydrate and fat bars, water as dots of the user's glass, and Log food. Totals with
 * entries that list no value say "at least" (principle 3); hide numbers hides energy (X-6), and an
 * amount past its target reads "above target", never red. Pure: the screen passes the day.
 */
export const FoodCard = memo(function FoodCard({
  day,
  units,
  hide,
  glassM3,
  bottleM3,
  onOpen,
  onLog,
  onWater,
}: {
  day: FoodDay;
  units: DietUnits;
  hide: boolean;
  glassM3: number | null;
  bottleM3: number | null;
  onOpen: () => void;
  onLog: () => void;
  /** Tap a dot: `add` a glass, or take the last one back. */
  onWater: (add: boolean | 'bottle') => void;
}) {
  const t = useTheme();
  const energy = total(day, 'energy_j');
  const target = day.target;
  const share = target && target.energyJ > 0 ? energy.total / target.energyJ : null;
  const unit = UNITS[units.energy].symbol;
  const macro = (id: string, label: string, goal: number | undefined) => {
    const x = total(day, id);
    const text = `${atLeast(grams(x.total), x.missing)}${goal ? ` / ${grams(goal)}` : ''}${goal && x.total > goal ? ' · above target' : ''}`;
    return <TargetBar label={label} value={x.total} target={goal ?? null} text={text} />;
  };
  const glasses = glassM3 ? Math.round(day.waterM3 / glassM3) : 0;
  const goalGlasses = glassM3 && target?.waterM3 ? Math.max(1, Math.round(target.waterM3 / glassM3)) : null;
  const dots = Math.max(goalGlasses ?? 0, glasses + 1);
  const energyLine = hide ? HIDDEN : `${atLeast(energyNumber(energy.total, units.energy, false), energy.missing)}`;
  return (
    <View style={{ gap: t.space.md, padding: t.space.md, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.line }}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel="Open food for this day" style={{ gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Kicker>Food</Kicker>
          <Label>{day.kind === 'training' ? 'Training day' : day.kind === 'rest' ? 'Rest day' : 'Fasting day'}</Label>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.lg }}>
          <TargetRing
            share={hide ? null : share}
            size={RING}
            accessibilityLabel={hide ? 'Energy hidden' : `Energy ${energyLine} ${unit}${target ? ` of ${energyNumber(target.energyJ, units.energy, false)}` : ''}`}
          >
            <Display size={energyLine.length > 6 ? 18 : 24} tabular>
              {energyLine}
            </Display>
            <Label>{hide ? 'hidden' : target ? `of ${energyNumber(target.energyJ, units.energy, false)} ${unit}` : unit}</Label>
            {share != null && share > 1 && !hide ? <Label tone="accent">above target</Label> : null}
          </TargetRing>
          <View style={{ flex: 1, gap: t.space.md }}>
            {macro('protein_g', 'Protein', target?.proteinG)}
            {macro('carbohydrate_g', 'Carbohydrate', target?.carbohydrateG)}
            {macro('fat_g', 'Fat', target?.fatG)}
          </View>
        </View>
        {!target ? <Label>No targets yet. Set them on the food day.</Label> : null}
      </Pressable>
      <View style={{ gap: t.space.xs }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label>Water</Label>
          <Label tone="ink">{`${waterText(day.waterM3, units)}${target?.waterM3 ? ` / ${waterText(target.waterM3, units)}` : ''}`}</Label>
        </View>
        {glassM3 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel={`${glasses} glasses`}>
            {Array.from({ length: dots }, (_, i) => {
              const full = i < glasses;
              return (
                <Pressable
                  key={i}
                  onPress={() => onWater(!full)}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={full ? 'Take back a glass of water' : 'Log a glass of water'}
                  style={{ width: t.space.lg, height: t.space.lg, borderRadius: t.radius.pill, borderWidth: t.effects.stroke, borderColor: full ? t.colors.accent : t.colors.edge, backgroundColor: full ? t.colors.accent : 'transparent' }}
                />
              );
            })}
          </View>
        ) : (
          <Label>Set your glass size in Profile, Lifestyle to log water in taps.</Label>
        )}
        {bottleM3 ? <TextButton label={`Add a bottle (${waterText(bottleM3, units)})`} glyph="plus" onPress={() => onWater('bottle')} /> : null}
      </View>
      <GhostButton label="Log food" tone="accent" solid onPress={onLog} />
    </View>
  );
});
