import { useMemo, useState } from 'react';
import { DIET, foodOwner, type Food } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { today } from './days';
import { NavList, NavRow } from '../../ui/NavRow';
import { SearchField } from '../../ui/SearchField';
import { findFoods } from './search';
import { useFoodMeaning } from './useFoodMeaning';

type Found = ReturnType<typeof findFoods>[number];

/** Search for a food and add it with a tap: a recipe's ingredients, a saved meal's and a stack's items. */
export function FoodAdder({ engine, placeholder, label, detail, onAdd }: { engine: Engine; placeholder: string; label: string; detail: (f: Found) => string | undefined; onAdd: (f: Found) => void }) {
  const [typed, setTyped] = useState('');
  const q = typed.trim().length >= DIET.pickerMinChars ? typed.trim() : '';
  const meaning = useFoodMeaning(q);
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
              glyph="plus"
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
