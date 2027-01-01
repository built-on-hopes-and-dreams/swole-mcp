import { router, useLocalSearchParams } from 'expo-router';
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { DIET, addDays, nearestSlot, scaled, type EntryOrigin } from '@swole/shared';
import { useLocal } from '../../../../data/hooks';
import { logStack, undoable } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, useShownDay } from '../../../../features/diet/days';
import { FoodRow, rowAmount } from '../../../../features/diet/FoodRow';
import { FOOD_TABLES, useDietUnits, useFoodDay, useHideNumbers, useSavedMeals } from '../../../../features/diet/hooks';
import { frequentForSlot, myFoods, recentFoods, supplements, type FoodBrief, type LastUse } from '../../../../features/diet/lists';
import { findFoods } from '../../../../features/diet/search';
import { readyFoodSearch } from '../../../../data/foodSearch';
import { useFoodMeaning } from '../../../../features/diet/useFoodMeaning';
import { stackLine, useStacks } from '../../../../features/diet/StackPicker';
import { TrayBar } from '../../../../features/diet/TrayBar';
import { tray } from '../../../../features/diet/tray';
import { Glyph, useTheme } from '../../../../theme/ThemeProvider';
import { Chip } from '../../../../ui/Chip';
import { PageList } from '../../../../ui/PageList';
import { Screen } from '../../../../ui/Screen';
import { SearchField } from '../../../../ui/SearchField';
import { Skeleton } from '../../../../ui/Skeleton';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Section } from '../../../../ui/Section';
import { Body, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';
import { ChipWrap } from '../../../../ui/ChipWrap';

/** A part of the list: its rows as one group under their heading, or something else. */
type Item = { key: string; head: string; rows: ReactNode } | { key: string; node: ReactNode };

/** How many rows of a section show at first, and each time more are asked for. */
const PART = 25;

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
  const meals = useSavedMeals();
  const { stacks, logged } = useStacks(engine, day);
  const meaning = useFoodMeaning(q);
  useEffect(readyFoodSearch, []);
  const results = useMemo(() => (q ? findFoods(engine, q, day, DIET.searchResults, meaning) : null), [engine, q, day, meaning]);

  const waiting = useStore(tray, (s) => s.items.length > 0);
  const at = () => atOnDay(day, engine.now(), slot?.usualTime);
  const open = (f: FoodBrief, origin: EntryOrigin) => router.push({ pathname: '/diet/portion', params: { food: f.id, origin } });
  const add = (f: FoodBrief, last: LastUse | null, origin: EntryOrigin) => {
    const a = rowAmount(f, last, units);
    const v = scaled({ energy_j: f.energyJ, protein_g: f.proteinG }, f, a.basisAmount);
    tray.add({ foodId: f.id, name: f.name, amount: a.portionId ? null : a.basisAmount, portionId: a.portionId, quantity: a.quantity, text: a.text, energyJ: v.energy_j ?? null, proteinG: v.protein_g ?? null, origin });
  };

  // A long list shows a part at a time: a section draws all its rows at once.
  const [shown, setShown] = useState<Record<string, number>>({});
  const items: Item[] = [];
  const rows = (head: string, list: readonly (FoodBrief & { last?: LastUse })[], origin: EntryOrigin) => {
    if (!list.length) return;
    items.push({
      key: head,
      head,
      rows: [
        ...list.slice(0, shown[head] ?? PART).map((f) => (
        <FoodRow key={f.id} food={f} last={f.last ?? null} units={units} hide={hide} onOpen={() => open(f, origin)} onAdd={() => add(f, f.last ?? null, origin)} />
        )),
        list.length > (shown[head] ?? PART) ? <NavRow key="more" title="Show more" tone="accent" onPress={() => setShown((s) => ({ ...s, [head]: (s[head] ?? PART) + PART }))} /> : null,
      ],
    });
  };
  if (results) {
    if (results.length) rows('Results', results, 'search');
    else
      items.push({
        key: 'none',
        node: (
          <View style={{ gap: t.space.sm, paddingVertical: t.space.md }}>
            <Body tone="muted">{`Nothing called “${q}”.`}</Body>
            <ChipWrap>
              <Chip label="Make it a food" glyph="plus" onPress={() => router.push({ pathname: '/diet/food', params: { name: q } })} />
              <Chip label="Quick add" glyph="plus" onPress={() => router.push({ pathname: '/diet/quick', params: { label: q, ...(slotId ? { slot: slotId } : {}) } })} />
              <Chip label="Scan" glyph="camera" onPress={() => router.push('/diet/scan')} />
            </ChipWrap>
          </View>
        ),
      });
  } else {
    if (slot && lists.yesterday)
      items.push({
        key: 'yesterday',
        node: (
          <NavList>
            <NavRow
              title={`Yesterday's ${slot.name.toLowerCase()}`}
              detail={`${lists.yesterday} ${lists.yesterday === 1 ? 'food' : 'foods'}`}
              glyph="plus"
              end={null}
              onPress={() => void undoable(engine, 'copy_meal', { fromDay: addDays(day, -1), mealSlotId: slot.id, toDay: day, toMealSlotId: slot.id }, `Logged yesterday's ${slot.name.toLowerCase()}`).then((logged) => logged && router.back())}
            />
          </NavList>
        ),
      });
    rows('Recent', lists.recent, 'recent');
    rows(slot ? `Frequent at ${slot.name.toLowerCase()}` : 'Frequent', lists.frequent, 'recent');
    if (meals.length)
      items.push({
        key: 'meals',
        head: 'Saved meals',
        rows: meals.map((m) => (
          <NavRow
            key={m.id}
            title={m.name}
            detail={`${m.items.length} ${m.items.length === 1 ? 'food' : 'foods'}`}
            badge="food"
            accessory={<Glyph name="plus" size={t.type.mark} color={t.colors.accent} />}
            end={null}
            hint="Logs it now. Hold to change it"
            onPress={() => slotId && void undoable(engine, 'log_saved_meal', { savedMealId: m.id, at: at(), mealSlotId: slotId }, `Logged ${m.name}`).then((logged) => logged && router.back())}
            onLongPress={() => router.push({ pathname: '/diet/meal', params: { id: m.id } })}
          />
        )),
      });
    if (stacks.length)
      items.push({
        key: 'stacks',
        head: 'Stacks',
        rows: stacks.map((s) => (
          <NavRow
            key={s.id}
            title={s.name}
            detail={stackLine(s, logged)}
            badge="layers"
            accessory={<Glyph name={logged.has(s.id) ? 'check' : 'plus'} size={t.type.mark} color={t.colors.accent} />}
            end={null}
            hint="Logs it now. Hold to change it"
            onPress={() => void logStack(engine, s, day)}
            onLongPress={() => router.push({ pathname: '/diet/stack', params: { id: s.id } })}
          />
        )),
      });
    items.push({
      key: 'more',
      node: (
        <NavList>
          <NavRow title="Saved meals" glyph="template" onPress={() => router.push('/diet/meals')} />
          <NavRow title="Stacks" glyph="layers" onPress={() => router.push('/diet/stacks')} />
          <NavRow title="New food" glyph="plus" onPress={() => router.push('/diet/food')} />
          <NavRow title="New recipe" glyph="plus" onPress={() => router.push({ pathname: '/diet/food', params: { kind: 'recipe' } })} />
        </NavList>
      ),
    });
    rows('My foods', lists.mine, 'search');
    rows('Supplements', lists.supplements, 'search');
  }

  return (
    <Screen title={`Log food, ${dayInWords(day)}`} scroll={false} dock={waiting ? <TrayBar slot={slot} at={at} units={units} hide={hide} /> : null}>
      <View style={{ gap: t.space.md, flex: 1 }}>
        {slots.length ? (
          <ChipWrap label="Meal">
            {slots.map((s) => (
              <Chip key={s.id} label={s.name} active={s.id === slotId} onPress={() => setPicked(s.id)} />
            ))}
          </ChipWrap>
        ) : (
          <Skeleton width={t.size.columns.title} height={t.size.skeleton.line} />
        )}
        <SearchField value={query} onChangeText={setQuery} placeholder="Roti, dal, paneer…" accessibilityLabel="Search foods" autoFocus />
        {/* While something is searched its results need the room over the keyboard. */}
        {q ? null : (
          <ChipWrap>
            <Chip label="Scan" glyph="camera" onPress={() => router.push('/diet/scan')} />
            <Chip label="Describe" glyph="note" onPress={() => router.push({ pathname: '/diet/describe', params: slotId ? { slot: slotId } : {} })} />
            <Chip label="Quick add" glyph="plus" onPress={() => router.push({ pathname: '/diet/quick', params: slotId ? { slot: slotId } : {} })} />
          </ChipWrap>
        )}
        <PageList
          style={{ flex: 1 }}
          data={items}
          keyExtractor={(i) => i.key}
          contentContainerStyle={{ gap: t.space.lg }}
          initialNumToRender={4}
          renderItem={({ item }) => ('head' in item ? <Section title={item.head}>{item.rows}</Section> : <>{item.node}</>)}
          ListEmptyComponent={<Label>Nothing logged yet</Label>}
        />
      </View>
    </Screen>
  );
}
