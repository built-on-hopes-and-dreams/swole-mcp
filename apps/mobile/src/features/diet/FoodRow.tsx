import { memo } from 'react';
import { scaled } from '@swole/shared';
import { NavRow } from '../../ui/NavRow';
import { IconButton } from '../../ui/IconButton';
import { basisAmountText, energyText, SOURCE_BADGE, type DietUnits } from './format';
import { defaultAmount, foodGlyph, type FoodBrief, type LastUse } from './lists';

/** The amount a row adds in one tap, and how it reads: the last use, else the first portion, else the basis amount. */
export function rowAmount(b: FoodBrief, last: LastUse | null, units: DietUnits): { basisAmount: number; text: string; portionId: string | null; quantity: number | null } {
  if (last?.portion) {
    const byPortion = last.portionId !== null;
    return { basisAmount: last.quantity * last.portion.basisAmount, text: `${Math.round(last.quantity * 10) / 10} × ${last.portion.label}`, portionId: last.portionId, quantity: byPortion ? last.quantity : null };
  }
  if (last) return { basisAmount: last.quantity, text: basisAmountText(last.quantity, b.basisUnit, units), portionId: null, quantity: null };
  const d = defaultAmount(b);
  return { basisAmount: d.basisAmount, text: d.label ? `1 × ${d.label}` : basisAmountText(d.basisAmount, b.basisUnit, units), portionId: b.portion?.id ?? null, quantity: b.portion ? 1 : null };
}

/**
 * One food in Log food (lifestyle 2.10): name and brand, its source badge (X-10), energy for the amount
 * it would add; tap for the portion sheet, + to put it in the tray as shown (a repeat food in two
 * taps, D-1).
 */
export const FoodRow = memo(function FoodRow({ food, last, units, hide, onOpen, onAdd }: { food: FoodBrief; last: LastUse | null; units: DietUnits; hide: boolean; onOpen: () => void; onAdd: () => void }) {
  const a = rowAmount(food, last, units);
  const energy = food.energyJ == null ? null : scaled({ energy_j: food.energyJ }, food, a.basisAmount).energy_j!;
  return (
    <NavRow badge={foodGlyph(food)}
      title={food.name}
      detail={[SOURCE_BADGE[food.sourceId] ?? food.sourceId, food.brand, a.text, energy == null ? 'energy not listed' : energyText(energy, units.energy, hide)].filter(Boolean).join(' · ')}
      hint="Choose how much"
      onPress={onOpen}
      end={<IconButton glyph="plus" accessibilityLabel={`Add ${a.text} of ${food.name}`} onPress={onAdd} />}
    />
  );
});
