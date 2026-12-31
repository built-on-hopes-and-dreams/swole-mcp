/**
 * The parts of the Food day (lifestyle 2.10): the day's totals as a chart, the day's kind
 * and Complete tick, meals as sections in time order with the workout on the same timeline (D-10),
 * entry rows (name, portion, energy, protein) and the Nutrients sheet (D-8: pinned first, coverage,
 * "at least" where an entry lists no value). Pure: the screen passes the day (get_day) and callbacks.
 */
import { memo } from 'react';
import { View } from 'react-native';
import { DIET, type CommandOutput, type DayKind, type LifestyleSettings, type NutrientId } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { clockOf } from '../lifestyle/time';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { FormGroup } from '../../ui/FormGroup';
import { IconButton } from '../../ui/IconButton';
import { NavList, NavRow } from '../../ui/NavRow';
import { Heading } from '../../ui/Section';
import { CheckRow } from '../../ui/ToggleRow';
import { SheetTitle } from '../../ui/SheetTitle';
import { Segmented } from '../../ui/Segmented';
import { Body, Label } from '../../ui/Text';
import { AgentRow } from '../live/AgentRow';
import { IntakeChart, type FoodDay } from './IntakeChart';
import { atLeast, energyText, grams, portionText, type DietUnits } from './format';
import { foodGlyph, type FoodBrief } from './lists';
import { NutrientGroups } from './NutrientGroups';
import { dayTitle } from './days';
import { LockedField } from '../../ui/LockedField';

export type DayEntry = FoodDay['entries'][number];
const total = (day: FoodDay, id: string) => day.totals.find((t) => t.nutrient === id)!;

/** The nutrients pinned first (D-8): the plan's, else the ones the user's diet type pins. */
export function pinnedNutrients(plans: CommandOutput<'get_nutrition_plan'> | null | undefined, settings: LifestyleSettings | null): readonly string[] {
  if (plans?.current?.pinned.length) return plans.current.pinned;
  return settings?.dietType ? DIET.pinnedByDiet[settings.dietType as keyof typeof DIET.pinnedByDiet] : [];
}

/** The day's totals as a chart. Tap: every nutrient. */
export const TotalsCard = memo(function TotalsCard({ day, units, hide, onOpen }: { day: FoodDay; units: DietUnits; hide: boolean; onOpen: () => void }) {
  return (
    <Card onPress={onOpen} hint="Opens every nutrient">
      <IntakeChart day={day} units={units} hide={hide} />
    </Card>
  );
});

const KINDS: { id: DayKind; label: string }[] = [
  { id: 'training', label: 'Training' },
  { id: 'rest', label: 'Rest' },
  { id: 'fasting', label: 'Fasting' },
];

/**
 * The day's kind (training, rest, fasting: D-6, D-12) and the Complete tick (only complete days count
 * toward the expenditure estimate, D-7). A day that has ended is fixed: both show, neither changes.
 */
export function KindSwitch({ day, onKind, onComplete }: { day: FoodDay; /** Its promise, null when the change was refused. */ onKind: (k: DayKind) => unknown; onComplete: (c: boolean) => void }) {
  if (day.fixed) {
    const kind = KINDS.find((k) => k.id === day.kind)!.label;
    return (
      <FormGroup>
        <LockedField label="Kind of day" value={day.complete || day.kind === 'fasting' ? `${kind}, complete` : kind} why="This day has ended, so its kind and completeness stay as they are." />
      </FormGroup>
    );
  }
  return (
    <FormGroup>
      <Segmented label="Kind of day" options={KINDS.map((k) => ({ value: k.id, label: k.label }))} value={day.kind} onChange={onKind} />
      {day.kind === 'fasting' ? null : <CheckRow label="Everything I ate is logged" checked={day.complete} onToggle={() => onComplete(!day.complete)} />}
    </FormGroup>
  );
}

type EntryFood = Pick<FoodBrief, 'kind' | 'basisUnit'>;

/** One entry: name, portion, energy and protein; tap to change it, hold for move, copy and delete. */
export const EntryRow = memo(function EntryRow({ e, food, units, hide, onPress, onMenu }: { e: DayEntry; /** Null: a quick add, or a food that is gone. */ food: EntryFood | null; units: DietUnits; hide: boolean; onPress: () => void; onMenu: () => void }) {
  const clock = useClock();
  const energy = e.values.energy_j;
  const protein = e.values.protein_g;
  return (
    <AgentRow root="food_entries" id={e.id}>
      <NavRow badge={e.foodId ? foodGlyph(food) : 'energy'}
        title={e.name}
        detail={`${clock(clockOf(e.at))} · ${e.foodId ? portionText(e, food?.basisUnit ?? null, units) : 'Quick add'}${e.note ? ` · ${e.note}` : ''}`}
        onPress={onPress}
        onLongPress={onMenu}
        hint="Hold for move, copy and delete"
        menuLabel="Move, copy or delete"
        value={energy == null ? '–' : energyText(energy, units.energy, hide)}
        valueDetail={protein == null ? 'protein –' : `${grams(protein)} protein`}
      />
    </AgentRow>
  );
});

/** A meal: its name and usual time, energy and protein (protein per meal, D-10), its entries. */
export function MealSection({
  name,
  usualTime,
  entries,
  units,
  hide,
  food,
  onEntry,
  onEntryMenu,
  onMealMenu,
  onAdd,
}: {
  name: string;
  usualTime: string | null;
  entries: readonly DayEntry[];
  units: DietUnits;
  hide: boolean;
  food: (foodId: string | null) => EntryFood | null;
  onEntry: (e: DayEntry) => void;
  onEntryMenu: (e: DayEntry) => void;
  onMealMenu: (() => void) | null;
  onAdd: () => void;
}) {
  const clock = useClock();
  const t = useTheme();
  const sum = (id: NutrientId) => entries.reduce((a, e) => a + (e.values[id] ?? 0), 0);
  const missing = (id: NutrientId) => entries.filter((e) => e.values[id] == null).length;
  return (
    <View style={{ gap: t.space.sm }}>
      <Heading
        title={usualTime ? `${name} · ${clock(usualTime)}` : name}
        end={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            {entries.length ? <Label>{`${hide ? '' : `${atLeast(energyText(sum('energy_j'), units.energy, false), missing('energy_j'))} · `}${atLeast(grams(sum('protein_g')), missing('protein_g'))} protein`}</Label> : null}
            {onMealMenu ? <IconButton glyph="more" onPress={onMealMenu} accessibilityLabel={`Copy, save or delete ${name}`} /> : null}
          </View>
        }
      />
      <NavList>
        {entries.map((e) => (
          <EntryRow key={e.id} e={e} food={food(e.foodId)} units={units} hide={hide} onPress={() => onEntry(e)} onMenu={() => onEntryMenu(e)} />
        ))}
        <NavRow title={entries.length ? 'Add' : `Add to ${name.toLowerCase()}`} glyph="plus" tone="accent" onPress={onAdd} />
      </NavList>
    </View>
  );
}

/** The workout on the food timeline (D-10): what was eaten before and after it reads around it. */
export function WorkoutMarker({ startedAt, endedAt }: { startedAt: string; endedAt: string | null }) {
  const clock = useClock();
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`Workout ${clock(clockOf(startedAt))}${endedAt ? ` to ${clock(clockOf(endedAt))}` : ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingVertical: t.space.xs }}>
      <View style={{ width: t.space.sm, height: t.space.sm, borderRadius: t.radius.pill, backgroundColor: t.colors.accent }} />
      <Label tone="accent">{`Workout ${clock(clockOf(startedAt))}${endedAt ? `–${clock(clockOf(endedAt))}` : ''}`}</Label>
      <View style={{ flex: 1, height: t.effects.hairline, backgroundColor: t.colors.accent }} />
    </View>
  );
}

/**
 * Meals in time order with the workouts placed between them: each workout goes before the first meal
 * whose usual time is after its start (meals without a time keep their place), the rest at the end.
 */
export function timeline<S extends { usualTime: string | null }>(slots: readonly S[], workouts: FoodDay['workouts']): ({ kind: 'slot'; slot: S } | { kind: 'workout'; w: FoodDay['workouts'][number] })[] {
  const out: ({ kind: 'slot'; slot: S } | { kind: 'workout'; w: FoodDay['workouts'][number] })[] = [];
  const left = [...workouts].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
  for (const slot of slots) {
    while (left.length && slot.usualTime && clockOf(left[0]!.startedAt) < slot.usualTime) out.push({ kind: 'workout', w: left.shift()! });
    out.push({ kind: 'slot', slot });
  }
  for (const w of left) out.push({ kind: 'workout', w });
  return out;
}

/**
 * Every nutrient of the day (D-8), read live with the plan's pins and Hide numbers: the groups, closed. A pinned one is
 * named on its group's line.
 */
export function NutrientsSheet({ day, pinned, units, hide }: { day: FoodDay; pinned: readonly string[]; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  const n = day.entries.length;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle glyph="layers" kicker={`Nutrients · ${dayTitle(day.day)}`} />
      {n ? (
        <NutrientGroups
          units={units}
          hide={hide}
          pinned={pinned}
          eaten={(id) => {
            const x = total(day, id);
            return { amount: x.total, reference: x.reference, listed: !x.missing ? 'all' : x.missing < n ? 'some' : 'none' };
          }}
        />
      ) : (
        <Body tone="muted">Nothing logged</Body>
      )}
    </View>
  );
}
