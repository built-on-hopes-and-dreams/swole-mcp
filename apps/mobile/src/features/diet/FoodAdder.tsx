import { basisAmountText, basisCellUnit, basisToSI, siToBasis, type DietUnits } from './format';
import { FoodAmountRow } from './FoodAmountRow';
import { FormGroup } from '../../ui/FormGroup';
import { useEffect, useMemo, useState } from 'react';
import { DIET, foodOwner, type Food } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { readyFoodSearch } from '../../data/foodSearch';
import { today } from './days';
import { foodGlyph } from './lists';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { NavList, NavRow } from '../../ui/NavRow';
import { SearchField } from '../../ui/SearchField';
import { findFoods } from './search';
import { useFoodMeaning } from './useFoodMeaning';

type Found = ReturnType<typeof findFoods>[number];

/** Search for a food and add it with a tap: a recipe's ingredients, a saved meal's and a stack's items. */
export function FoodAdder({ engine, placeholder, label, detail, onAdd }: { engine: Engine; placeholder: string; label: string; detail: (f: Found) => string | undefined; onAdd: (f: Found) => void }) {
  const t = useTheme();
  const [typed, setTyped] = useState('');
  const q = typed.trim().length >= DIET.pickerMinChars ? typed.trim() : '';
  const meaning = useFoodMeaning(q);
  useEffect(readyFoodSearch, []);
  const found = useMemo(() => (q ? findFoods(engine, q, today(), DIET.pickerResults, meaning) : []), [engine, q, meaning]);
  return (
    <>
      <SearchField value={typed} onChangeText={setTyped} placeholder={placeholder} accessibilityLabel={label} />
      {found.length ? (
        <NavList>
          {found.map((f) => (
            <NavRow
              key={f.id}
              title={f.name}
              detail={detail(f)}
              badge={foodGlyph(f)}
              accessory={<Glyph name="plus" size={t.type.mark} color={t.colors.accent} />}
              end={null}
              onPress={() => {
                onAdd(f);
                setTyped('');
              }}
            />
          ))}
        </NavList>
      ) : null}
    </>
  );
}

/** The foods these rows name, as they are now; null for one that is gone. */
export const useFoodsOf = (engine: Engine, rows: readonly { foodId: string }[]) =>
  useMemo(() => new Map<string, Food | null>(rows.map((i) => [i.foodId, engine.aggregate('food', { id: i.foodId }, { owner: foodOwner(engine.owner, i.foodId) })?.value ?? null])), [engine, rows]);

/** A food with how much of it: by weight, volume or count (`quantity`), or in portions. */
export interface FoodAmount {
  key: string;
  foodId: string;
  quantity: number;
  portion?: { label: string; basisAmount: number } | null;
}

/** Foods with how much of each, on the keypad. `explain` says what a portion comes to beside it. */
export function FoodAmounts({ foods, rows, units, group, explain, onQuantity, onRemove }: { foods: ReadonlyMap<string, Food | null>; rows: readonly FoodAmount[]; units: DietUnits; group: string; explain?: boolean; onQuantity: (key: string, quantity: number) => void; onRemove: (key: string) => void }) {
  if (!rows.length) return null;
  return (
    <FormGroup>
      {rows.map((i) => {
        const f = foods.get(i.foodId);
        const unit = f?.current.basisUnit ?? 'g';
        return (
          <FoodAmountRow
            key={i.key}
            glyph={foodGlyph(f ? { kind: f.kind, basisUnit: unit } : null)}
            name={f?.current.name ?? 'A food that is gone'}
            detail={!explain ? undefined : i.portion ? `× ${i.portion.label} (${basisAmountText(i.portion.basisAmount, unit, units)})` : basisAmountText(i.quantity, unit, units)}
            si={i.portion ? i.quantity : basisToSI(i.quantity, unit)}
            unit={i.portion ? null : basisCellUnit(unit, units)}
            fraction={!!i.portion || unit === 'unit'}
            group={group}
            onCommit={(si) => onQuantity(i.key, i.portion ? si : siToBasis(si, unit))}
            onRemove={() => onRemove(i.key)}
          />
        );
      })}
    </FormGroup>
  );
}
