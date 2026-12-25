/**
 * The Food day's hold menus as sheets (lifestyle 2.10 "long-press to edit, move, copy, delete"): an
 * entry's (edit, move to a meal or day, copy, delete) and a meal's (copy, save as a meal, delete).
 * Sheets render at the app root, outside the user scope, so the engine and the day come in as props;
 * each reads the day itself (get_day, live), so what an agent changes reaches an open sheet (X-5).
 */
import { useState } from 'react';
import { View } from 'react-native';
import type { Engine } from '../../data/engine';
import { useQuery } from '../../data/query';
import { useClock } from '../../lib/clock';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { NavList, NavRow } from '../../ui/NavRow';
import { SheetTitle } from '../../ui/SheetTitle';
import { Label } from '../../ui/Text';
import { CalendarSheet } from './CalendarSheet';
import { NutrientsSheet, pinnedNutrients } from './DayParts';
import { dayTitle } from './days';
import { copyDay, copyEntries, copyMeal, deleteEntries, moveEntry, saveMealFrom } from './entryActions';
import type { FoodDay } from './IntakeChart';
import type { DietUnits } from './format';
import { useSettingsOf } from './settings';

type Slot = FoodDay['mealSlots'][number];
/** Opens the next sheet once this one has closed (the sheet layer shows one at a time). */
export type Then = (next: (close: (after?: () => void) => void) => React.ReactNode) => void;

/** A meal slot to pick, for move and copy. */
export function SlotPick({ title, slots, current, onPick }: { title: string; slots: readonly Slot[]; current: string | null; onPick: (s: Slot) => void }) {
  const clock = useClock();
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Meal" title={title} />
      <NavList>
        {slots.map((s) => (
          <NavRow key={s.id} title={s.name} detail={s.id === current ? 'Now here' : s.usualTime ? clock(s.usualTime) : undefined} onPress={() => onPick(s)} />
        ))}
      </NavList>
    </View>
  );
}

/** The day, live: the same read the Food day draws, so an open sheet follows an agent's change. */
const useLiveDay = (engine: Engine, day: string) => useQuery(engine, 'get_day', { day }).data;

/** Said in a sheet whose entry or meal went while it was open (deleted on another phone or by an agent). */
function Gone({ kicker, what }: { kicker: string; what: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker={kicker} title="Not there any more" />
      <Label>{what}</Label>
    </View>
  );
}

/** An entry's menu: edit, move (meal, or another day), copy to a day and meal, delete with Undo. */
export function EntryMenu({ engine, entryId, day, close, then, onEdit }: { engine: Engine; entryId: string; day: string; close: (after?: () => void) => void; then: Then; onEdit: () => void }) {
  const t = useTheme();
  const food = useLiveDay(engine, day);
  const e = food?.entries.find((x) => x.id === entryId);
  if (!food) return null;
  if (!e) return <Gone kicker="Food" what="This food was deleted or moved since the menu opened." />;
  const slots = food.mealSlots;
  const pickDayThenSlot = (title: string, act: (d: string, s: Slot) => void) =>
    close(() =>
      then((c1) => (
        <CalendarSheet engine={engine} day={day} title={title} onPick={(d) => c1(() => then((c2) => <SlotPick title={`${title}: ${dayTitle(d)}`} slots={slots} current={null} onPick={(s) => c2(() => act(d, s))} />))} />
      )),
    );
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Food" title={e.name} />
      <NavList>
        <NavRow glyph="edit" title="Change" onPress={() => close(onEdit)} />
        <NavRow
          glyph="food"
          title="Move to another meal"
          onPress={() => close(() => then((c) => <SlotPick title="Move to" slots={slots} current={e.mealSlotId} onPick={(s) => c(() => void moveEntry(engine, e, { day, mealSlotId: s.id }, s.name))} />))}
        />
        <NavRow glyph="calendar" title="Move to another day" onPress={() => pickDayThenSlot('Move to', (d, s) => void moveEntry(engine, e, { day: d, mealSlotId: s.id }, `${s.name}, ${dayTitle(d)}`))} />
        <NavRow glyph="layers" title="Copy to a day" onPress={() => pickDayThenSlot('Copy to', (d, s) => void copyEntries(engine, [e], { day: d, mealSlotId: s.id }, `${s.name}, ${dayTitle(d)}`))} />
        <NavRow glyph="trash" title="Delete" tone="danger" onPress={() => close(() => void deleteEntries(engine, [e], e.name))} />
      </NavList>
    </View>
  );
}

/** A meal's entries on the live day; null while the day loads. */
function useMeal(engine: Engine, day: string, slotId: string) {
  const food = useLiveDay(engine, day);
  if (!food) return null;
  return { slots: food.mealSlots, slot: food.mealSlots.find((s) => s.id === slotId) ?? null, entries: food.entries.filter((e) => e.mealSlotId === slotId) };
}

/** A meal's menu: copy it to a day and meal, save it as a meal to log in one tap, delete it with Undo. */
export function MealMenu({ engine, slotId, day, close, then }: { engine: Engine; slotId: string; day: string; close: (after?: () => void) => void; then: Then }) {
  const t = useTheme();
  const meal = useMeal(engine, day, slotId);
  if (!meal) return null;
  const { slot, slots, entries } = meal;
  if (!slot || !entries.length) return <Gone kicker="Meal" what="This meal has nothing logged in it now." />;
  const foods = entries.filter((e) => e.foodId).length;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Meal" title={slot.name} />
      <NavList>
        <NavRow
          glyph="layers"
          title="Copy to a day"
          onPress={() =>
            close(() =>
              then((c1) => (
                <CalendarSheet
                  engine={engine}
                  day={day}
                  title="Copy meal to"
                  onPick={(d) => c1(() => then((c2) => <SlotPick title={`Copy to ${dayTitle(d)}`} slots={slots} current={null} onPick={(s) => c2(() => void copyMeal(engine, day, slot.id, d, s.id, `${s.name}, ${dayTitle(d)}`))} />))}
                />
              )),
            )
          }
        />
        {foods ? <NavRow glyph="template" title="Save as a meal" onPress={() => close(() => then((c) => <SaveMealSheet engine={engine} day={day} slotId={slot.id} close={c} />))} /> : null}
        <NavRow glyph="trash" title="Delete the meal" tone="danger" onPress={() => close(() => void deleteEntries(engine, entries, `${slot.name} (${entries.length} foods)`))} />
      </NavList>
    </View>
  );
}

function SaveMealSheet({ engine, day, slotId, close }: { engine: Engine; day: string; slotId: string; close: (after?: () => void) => void }) {
  const t = useTheme();
  const meal = useMeal(engine, day, slotId);
  const [name, setName] = useState<string | null>(null);
  if (!meal) return null;
  const { slot, entries } = meal;
  if (!slot || !entries.length) return <Gone kicker="Saved meal" what="This meal has nothing logged in it now." />;
  const shown = name ?? `Usual ${slot.name.toLowerCase()}`;
  const quick = entries.filter((e) => !e.foodId).length;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Saved meal" title="Save this meal" />
      <Field label="Name" value={shown} onChangeText={setName} maxLength={80} autoFocus />
      {quick ? <Label>{`${quick} quick ${quick === 1 ? 'add stays' : 'adds stay'} out: a saved meal holds foods.`}</Label> : null}
      <GhostButton label="Save meal" tone="accent" solid disabled={!shown.trim()} onPress={() => close(() => void saveMealFrom(engine, shown.trim(), entries))} />
    </View>
  );
}

/** Every nutrient of the day (D-8), pinned first, read live with the plan's pins and Hide numbers. */
export function LiveNutrientsSheet({ engine, day, units }: { engine: Engine; day: string; units: DietUnits }) {
  const food = useLiveDay(engine, day);
  const plans = useQuery(engine, 'get_nutrition_plan', { day }).data;
  const settings = useSettingsOf(engine);
  if (!food) return null;
  return <NutrientsSheet day={food} pinned={pinnedNutrients(plans, settings)} units={units} hide={settings?.hideNumbers ?? false} onPin={null} />;
}

/** Copy the whole day to another day (D-1). */
export function copyDaySheet(engine: Engine, day: string, then: Then) {
  then((c) => <CalendarSheet engine={engine} day={day} title="Copy this day to" onPick={(d) => c(() => void copyDay(engine, day, d, dayTitle(d)))} />);
}
