import { router, useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { DIET, addDays, nearestSlot, scaled, type EntryOrigin } from '@swole/shared';
import { useLocal } from '../../../../data/hooks';
import { logStack, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayTitle, useShownDay } from '../../../../features/diet/days';
import { FoodRow, rowAmount } from '../../../../features/diet/FoodRow';
import { FOOD_TABLES, useDietUnits, useFoodDay, useHideNumbers } from '../../../../features/diet/hooks';
import { frequentForSlot, myFoods, recentFoods, supplements, type FoodBrief, type LastUse } from '../../../../features/diet/lists';
import { findFoods } from '../../../../features/diet/search';
import { useFoodMeaning } from '../../../../features/diet/useFoodMeaning';
import { useStacks } from '../../../../features/diet/StackPicker';
import { TrayBar } from '../../../../features/diet/TrayBar';
import { tray } from '../../../../features/diet/tray';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Chip } from '../../../../ui/Chip';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { SearchField } from '../../../../ui/SearchField';
import { Skeleton } from '../../../../ui/Skeleton';
import { Body, Kicker, Label } from '../../../../ui/Text';
import { useOverlayInset } from '../../../../ui/overlayInset';
import { useUserScope } from '../../../../user/UserScope';

type Item = { key: string; head: string } | { key: string; food: FoodBrief; last: LastUse | null; origin: EntryOrigin } | { key: string; node: ReactNode };

/**
 * Log food (lifestyle 2.10, D-1): search on top, focused; with an empty box, Recent, Frequent for this
 * meal, yesterday's same meal, Saved meals, Stacks, My foods and Supplements. A tap opens the portion
 * sheet; + puts the food in the tray as shown, and the tray logs everything in it as one change.
 */
export default function LogFood() {
  const t = useTheme();
  const { engine } = useUserScope();
  const params = useLocalSearchParams<{ slot?: string }>();
  const day = useShownDay();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const food = useFoodDay(day).data;
  const overlay = useOverlayInset();
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim());
  const [picked, setPicked] = useState<string | null>(params.slot ?? null);
  const slots = food?.mealSlots ?? [];
  const slot = slots.find((s) => s.id === picked) ?? nearestSlot(slots, atOnDay(day, engine.now()));
  const slotId = slot?.id ?? null;

  const lists = useLocal(
    engine,
    [...FOOD_TABLES, 'food_entries'],
    () => ({
      recent: recentFoods(engine.sql, engine.owner),
      frequent: slotId ? frequentForSlot(engine.sql, engine.owner, slotId, day) : [],
      mine: myFoods(engine.sql, engine.owner),
      supplements: supplements(engine.sql, engine.owner),
      yesterday: slotId ? (engine.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM main.food_entries WHERE owner_id = ? AND day = ? AND meal_slot_id = ?', engine.owner, addDays(day, -1), slotId)?.n ?? 0) : 0,
    }),
    [slotId, day],
  );
  const meals = useLocal(engine, ['saved_meals', 'saved_meal_items'], () => engine.aggregates('saved_meal', { archived_at: null }, [['name', 'asc']]).map((x) => x.value), []);
  const { stacks, logged } = useStacks(engine, day);
  const meaning = useFoodMeaning(q);
  const results = useMemo(() => (q ? findFoods(engine, q, day, DIET.searchResults, meaning) : null), [engine, q, day, meaning]);

  const at = () => atOnDay(day, engine.now(), slot?.usualTime);
  const open = (f: FoodBrief, origin: EntryOrigin) => router.push({ pathname: '/diet/portion', params: { food: f.id, origin } });
  const add = (f: FoodBrief, last: LastUse | null, origin: EntryOrigin) => {
    const a = rowAmount(f, last, units);
    const v = scaled({ energy_j: f.energyJ, protein_g: f.proteinG }, f, a.basisAmount);
    tray.add({ foodId: f.id, name: f.name, amount: a.portionId ? null : a.basisAmount, portionId: a.portionId, quantity: a.quantity, text: a.text, energyJ: v.energy_j ?? null, proteinG: v.protein_g ?? null, origin });
  };

  const items: Item[] = [];
  const rows = (head: string, list: readonly (FoodBrief & { last?: LastUse })[], origin: EntryOrigin) => {
    if (!list.length) return;
    items.push({ key: `h-${head}`, head });
    for (const f of list) items.push({ key: `${head}-${f.id}`, food: f, last: f.last ?? null, origin });
  };
  if (results) {
    if (results.length) rows('Results', results, 'search');
    else
      items.push({
        key: 'none',
        node: (
          <View style={{ gap: t.space.sm, paddingVertical: t.space.md }}>
            <Body tone="muted">{`Nothing called “${q}”.`}</Body>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              <Chip label="Make it a food" glyph="plus" onPress={() => router.push({ pathname: '/diet/food', params: { name: q } })} />
              <Chip label="Quick add" glyph="plus" onPress={() => router.push({ pathname: '/diet/quick', params: { label: q, ...(slotId ? { slot: slotId } : {}) } })} />
              <Chip label="Scan" glyph="camera" onPress={() => router.push('/diet/scan')} />
            </View>
          </View>
        ),
      });
  } else {
    if (slot && lists.yesterday)
      items.push({
        key: 'yesterday',
        node: (
          <Pressable
            accessibilityRole="button"
            onPress={() => void undoable(engine, 'copy_meal', { fromDay: addDays(day, -1), mealSlotId: slot.id, toDay: day, toMealSlotId: slot.id }, `Logged yesterday's ${slot.name.toLowerCase()}`).then(() => router.back())}
            style={{ paddingVertical: t.space.md, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}
          >
            <Body weight="500">{`Yesterday's ${slot.name.toLowerCase()}`}</Body>
            <Label>{`${lists.yesterday} ${lists.yesterday === 1 ? 'food' : 'foods'}, logged again in one tap`}</Label>
          </Pressable>
        ),
      });
    rows('Recent', lists.recent, 'recent');
    rows(slot ? `Frequent at ${slot.name.toLowerCase()}` : 'Frequent', lists.frequent, 'recent');
    if (meals.length) {
      items.push({ key: 'h-meals', head: 'Saved meals' });
      for (const m of meals)
        items.push({
          key: `meal-${m.id}`,
          node: (
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Logs it now. Hold to change it"
              onPress={() => slotId && void undoable(engine, 'log_saved_meal', { savedMealId: m.id, at: at(), mealSlotId: slotId }, `Logged ${m.name}`).then(() => router.back())}
              onLongPress={() => router.push({ pathname: '/diet/meal', params: { id: m.id } })}
              style={{ paddingVertical: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}
            >
              <Body weight="500">{m.name}</Body>
              <Label>{`${m.items.length} ${m.items.length === 1 ? 'food' : 'foods'} · one tap`}</Label>
            </Pressable>
          ),
        });
    }
    items.push({ key: 'h-stacks', head: 'Stacks' });
    for (const s of stacks)
      items.push({
        key: `stack-${s.id}`,
        node: (
          <Pressable
            accessibilityRole="button"
            onPress={() => void logStack(engine, s, day)}
            onLongPress={() => router.push({ pathname: '/diet/stack', params: { id: s.id } })}
            style={{ paddingVertical: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}
          >
            <Body weight="500">{s.name}</Body>
            <Label>{logged.has(s.id) ? 'Logged today' : `${s.items.length} ${s.items.length === 1 ? 'item' : 'items'} · one tap`}</Label>
          </Pressable>
        ),
      });
    items.push({
      key: 'stacks-more',
      node: (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, paddingVertical: t.space.sm }}>
          <Chip label="Stacks" glyph="layers" onPress={() => router.push('/diet/stacks')} />
          <Chip label="Saved meals" glyph="template" onPress={() => router.push('/diet/meals')} />
          <Chip label="New food" glyph="plus" onPress={() => router.push('/diet/food')} />
          <Chip label="New recipe" glyph="plus" onPress={() => router.push({ pathname: '/diet/food', params: { kind: 'recipe' } })} />
        </View>
      ),
    });
    rows('My foods', lists.mine, 'search');
    rows('Supplements', lists.supplements, 'search');
  }

  return (
    <Screen scroll={false} footer={<TrayBar day={day} slotId={slotId} at={at} units={units} hide={hide} />}>
      <PageHeader eyebrow={`Log food · ${dayTitle(day)}`} title={slot?.name ?? 'Log food'} />
      <View style={{ gap: t.space.md, flex: 1 }}>
        {slots.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Meal">
            {slots.map((s) => (
              <Chip key={s.id} label={s.name} active={s.id === slotId} onPress={() => setPicked(s.id)} />
            ))}
          </View>
        ) : (
          <Skeleton width={t.size.columns.title} height={t.size.skeleton.line} />
        )}
        <SearchField value={query} onChangeText={setQuery} placeholder="Roti, dal, paneer…" accessibilityLabel="Search foods" autoFocus />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          <Chip label="Scan" glyph="camera" onPress={() => router.push('/diet/scan')} />
          <Chip label="Describe" glyph="note" onPress={() => router.push({ pathname: '/diet/describe', params: slotId ? { slot: slotId } : {} })} />
          <Chip label="Quick add" glyph="plus" onPress={() => router.push({ pathname: '/diet/quick', params: slotId ? { slot: slotId } : {} })} />
        </View>
        <FlatList
          style={{ flex: 1 }}
          data={items}
          keyExtractor={(i) => i.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: overlay + t.space.lg }}
          initialNumToRender={14}
          renderItem={({ item }) =>
            'head' in item ? (
              <Kicker tone="muted" style={{ marginTop: t.space.md }}>
                {item.head}
              </Kicker>
            ) : 'food' in item ? (
              <FoodRow food={item.food} last={item.last} units={units} hide={hide} onOpen={() => open(item.food, item.origin)} onAdd={() => add(item.food, item.last, item.origin)} />
            ) : (
              <>{item.node}</>
            )
          }
          ListEmptyComponent={<Label>Search for a food, or scan a barcode.</Label>}
        />
      </View>
    </Screen>
  );
}
