import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { DIET, foodOwner, type CommandInput, type Food, type MealItem } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useTheme } from '../../theme/ThemeProvider';
import { CellField } from '../../ui/CellField';
import { IconButton } from '../../ui/IconButton';
import { NumberCell } from '../../ui/NumberCell';
import { SearchField } from '../../ui/SearchField';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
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
    <View style={{ gap: t.space.md }}>
      {items.map((i) => {
        const f = foods.get(i.foodId);
        const unit = f?.current.basisUnit ?? 'g';
        return (
          <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingBottom: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}>
            <View style={{ flex: 1, gap: t.space.xxs }}>
              <Body numberOfLines={2}>{f?.current.name ?? 'A food that is gone'}</Body>
              <Label>{i.portion ? `× ${i.portion.label} (${basisAmountText(i.portion.basisAmount, unit, units)})` : basisAmountText(i.quantity, unit, units)}</Label>
            </View>
            <View style={{ width: t.size.columns.amount }}>
              <CellField stack label={i.portion ? 'How many' : 'How much'}>
                <NumberCell
                  si={i.portion ? i.quantity : basisToSI(i.quantity, unit)}
                  unit={i.portion ? null : basisCellUnit(unit, units)}
                  fraction={!!i.portion || unit === 'unit'}
                  locked={false}
                  label={`${f?.current.name ?? 'Item'} amount`}
                  group="items"
                  onCommit={(si) => si != null && si > 0 && update(i.key, i.portion ? si : siToBasis(si, unit))}
                />
              </CellField>
            </View>
            <IconButton glyph="trash" accessibilityLabel={`Remove ${f?.current.name ?? 'item'}`} onPress={() => onChange(items.filter((x) => x.key !== i.key))} />
          </View>
        );
      })}
      <SearchField value={q} onChangeText={setQ} placeholder={placeholder} accessibilityLabel="Search foods to add" />
      {found.map((f) => (
        <TextButton
          key={f.id}
          label={`${f.name}${f.portion ? ` · 1 × ${f.portion.label}` : ''}`}
          glyph="plus"
          tone="ink"
          onPress={() => {
            onChange([...items, { key: `i${++keys}`, foodId: f.id, quantity: f.portion ? 1 : f.basisAmount, portion: f.portion ? { label: f.portion.label, basisAmount: f.portion.basisAmount } : null }]);
            setQ('');
          }}
        />
      ))}
    </View>
  );
}
