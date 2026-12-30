import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { DIET, foodOwner, type CommandInput, type Food, type MealItem } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useTheme } from '../../theme/ThemeProvider';
import { SearchField } from '../../ui/SearchField';
import { FormGroup } from '../../ui/FormGroup';
import { NavList, NavRow } from '../../ui/NavRow';
import { FoodAmountRow } from './FoodAmountRow';
import { basisAmountText, basisCellUnit, basisToSI, siToBasis, type DietUnits } from './format';
import { findFoods } from './search';
import { useFoodMeaning } from './useFoodMeaning';
import { today } from './days';

/** One item of a saved meal or a stack, as an editor holds it. */
export interface EditItem {
  key: string;
  foodId: string;
  quantity: number;
  portion: { label: string; basisAmount: number } | null;
}

let keys = 0;
export const editItems = (items: readonly MealItem[]): EditItem[] => items.map((i) => ({ key: `i${++keys}`, foodId: i.foodId, quantity: i.quantity, portion: i.portion }));

type ItemInput = NonNullable<CommandInput<'create_saved_meal'>['items']>[number];

/** What the commands take for an item: its portion by id (matched by label and size), else the amount. */
export function itemInputs(engine: Engine, items: readonly EditItem[]): ItemInput[] {
  return items.map((i) => {
    if (!i.portion) return { foodId: i.foodId, amount: i.quantity };
    const f = engine.aggregate('food', { id: i.foodId }, { owner: foodOwner(engine.owner, i.foodId) })?.value;
    const p = f?.portions.find((x) => x.label === i.portion!.label && x.basisAmount === i.portion!.basisAmount);
    return p ? { foodId: i.foodId, portionId: p.id, quantity: i.quantity } : { foodId: i.foodId, amount: i.quantity * i.portion.basisAmount };
  });
}

/**
 * The foods of a saved meal or a daily stack (D-2, D-11): each with how much, on the keypad, and
 * search to add one (it comes in at its first portion). Used by both editors.
 */
export function ItemsEditor({ engine, items, onChange, units, placeholder }: { engine: Engine; items: readonly EditItem[]; onChange: (items: EditItem[]) => void; units: DietUnits; placeholder: string }) {
  const t = useTheme();
  const [q, setQ] = useState('');
  const meaning = useFoodMeaning(q.trim().length >= DIET.pickerMinChars ? q : '');
  const found = useMemo(() => (q.trim().length >= DIET.pickerMinChars ? findFoods(engine, q.trim(), today(), DIET.pickerResults, meaning) : []), [engine, q, meaning]);
  const foods = useMemo(() => new Map<string, Food | null>(items.map((i) => [i.foodId, engine.aggregate('food', { id: i.foodId }, { owner: foodOwner(engine.owner, i.foodId) })?.value ?? null])), [engine, items]);
  const update = (key: string, quantity: number) => onChange(items.map((x) => (x.key === key ? { ...x, quantity } : x)));
  return (
    <View style={{ gap: t.space.sm }}>
      {items.length ? (
        <FormGroup>
          {items.map((i) => {
            const f = foods.get(i.foodId);
            const unit = f?.current.basisUnit ?? 'g';
            return (
              <FoodAmountRow
                key={i.key}
                name={f?.current.name ?? 'A food that is gone'}
                detail={i.portion ? `× ${i.portion.label} (${basisAmountText(i.portion.basisAmount, unit, units)})` : basisAmountText(i.quantity, unit, units)}
                si={i.portion ? i.quantity : basisToSI(i.quantity, unit)}
                unit={i.portion ? null : basisCellUnit(unit, units)}
                fraction={!!i.portion || unit === 'unit'}
                group="items"
                onCommit={(si) => update(i.key, i.portion ? si : siToBasis(si, unit))}
                onRemove={() => onChange(items.filter((x) => x.key !== i.key))}
              />
            );
          })}
        </FormGroup>
      ) : null}
      <SearchField value={q} onChangeText={setQ} placeholder={placeholder} accessibilityLabel="Search foods to add" />
      {found.length ? (
        <NavList>
          {found.map((f) => (
            <NavRow
              key={f.id}
              title={f.name}
              detail={f.portion ? `1 × ${f.portion.label}` : undefined}
              glyph="plus"
              end={null}
              onPress={() => {
                onChange([...items, { key: `i${++keys}`, foodId: f.id, quantity: f.portion ? 1 : f.basisAmount, portion: f.portion ? { label: f.portion.label, basisAmount: f.portion.basisAmount } : null }]);
                setQ('');
              }}
            />
          ))}
        </NavList>
      ) : null}
    </View>
  );
}

/** What of the rows is the meal's own: their keys only tell them apart on the screen. */
export const withoutKeys = (items: readonly EditItem[]) => items.map(({ key: _k, ...x }) => x);
