/**
 * The parts of the Food day (lifestyle 2.10): the day's totals as a chart, the day's kind
 * and Complete tick, meals as sections in time order with the workout on the same timeline (D-10),
 * entry rows (name, portion, energy, protein) and the Nutrients sheet (D-8: pinned first, coverage,
 * "at least" where an entry lists no value). Pure: the screen passes the day (get_day) and callbacks.
 */
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { DIET, NUTRIENTS, UNITS, shareOfReference, type CommandOutput, type DayKind, type LifestyleSettings, type NutrientId } from '@swole/shared';
import { useClock } from '../../lib/clock';
import { clockOf } from '../lifestyle/time';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { FormGroup, GroupRow } from '../../ui/FormGroup';
import { IconButton } from '../../ui/IconButton';
import { NavList, NavRow } from '../../ui/NavRow';
import { Heading, Section } from '../../ui/Section';
import { ToggleRow } from '../../ui/ToggleRow';
import { SheetTitle } from '../../ui/SheetTitle';
import { Segmented } from '../../ui/Segmented';
import { Body, Label } from '../../ui/Text';
import { AgentRow } from '../live/AgentRow';
import { IntakeChart, type FoodDay } from './IntakeChart';
import { atLeast, energyNumber, energyText, grams, HIDDEN, nutrientAmount, portionText, type DietUnits } from './format';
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
    <Card onPress={onOpen} label="Every nutrient of this day">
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
export function KindSwitch({ day, onKind, onComplete }: { day: FoodDay; onKind: (k: DayKind) => void; onComplete: (c: boolean) => void }) {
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
      {day.kind === 'fasting' ? (
        <GroupRow>
          <Body tone="muted">A fasting day counts as complete.</Body>
        </GroupRow>
      ) : (
        <ToggleRow label="Everything I ate is logged" checked={day.complete} onToggle={() => onComplete(!day.complete)} />
      )}
    </FormGroup>
  );
}

/** One entry: name, portion, energy and protein; tap to change it, hold for move, copy and delete. */
export const EntryRow = memo(function EntryRow({ e, basisUnit, units, hide, onPress, onMenu }: { e: DayEntry; basisUnit: 'g' | 'ml' | 'unit' | null; units: DietUnits; hide: boolean; onPress: () => void; onMenu: () => void }) {
  const clock = useClock();
  const t = useTheme();
  const energy = e.values.energy_j;
  const protein = e.values.protein_g;
  return (
    <AgentRow root="food_entries" id={e.id}>
      <NavRow
        title={e.name}
        detail={`${clock(clockOf(e.at))} · ${e.foodId ? portionText(e, basisUnit, units) : 'Quick add'}${e.note ? ` · ${e.note}` : ''}`}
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
  basisUnit,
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
  basisUnit: (foodId: string | null) => 'g' | 'ml' | 'unit' | null;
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
          <EntryRow key={e.id} e={e} basisUnit={basisUnit(e.foodId)} units={units} hide={hide} onPress={() => onEntry(e)} onMenu={() => onEntryMenu(e)} />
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
 * Every nutrient of the day (D-8): pinned ones first, then the rest in the catalogue's order. Each
 * shows the total ("at least" when entries list no value), how many entries had no value, and the
 * share of the user's reference when one is entered for their age and basis.
 */
export function NutrientsSheet({ day, pinned, units, hide, onPin }: { day: FoodDay; pinned: readonly string[]; units: DietUnits; hide: boolean; onPin: (() => void) | null }) {
  const t = useTheme();
  const n = day.entries.length;
  const order = [...pinned, ...NUTRIENTS.map((x) => x.id).filter((id) => !pinned.includes(id))];
  const row = (id: string) => {
    const def = NUTRIENTS.find((x) => x.id === id)!;
    const x = total(day, id);
    const share = shareOfReference(x.total, x.reference);
    const amount = atLeast(nutrientAmount(def.id, x.total, units, hide && id === 'energy_j'), x.missing);
    return (
      <GroupRow key={id}><View accessible accessibilityLabel={`${def.label}, ${amount}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <View style={{ flex: 1 }}>
          <Body weight={pinned.includes(id) ? '700' : '400'}>{def.label}</Body>
          <Label>{n === 0 ? 'Nothing logged' : x.missing ? `${n - x.missing} of ${n} foods list it` : `All ${n} foods list it`}</Label>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Body>{amount}</Body>
          <Label>{share == null || (hide && id === 'energy_j') ? '' : `${Math.round(share * 100)}% of ${x.referenceKind === 'ai' ? 'adequate intake' : 'reference'}`}</Label>
        </View>
      </View></GroupRow>
    );
  };
  return (
    <View style={{ gap: t.space.sm }}>
      <SheetTitle glyph="layers" kicker="Nutrients" title="This day" />
      {pinned.length || onPin ? (
        <Section title="Pinned">
          {pinned.map(row)}
          {onPin ? <NavRow title="Change pinned" tone="accent" onPress={onPin} /> : null}
        </Section>
      ) : null}
      <Section title="All nutrients">{order.filter((id) => !pinned.includes(id)).map(row)}</Section>
    </View>
  );
}
