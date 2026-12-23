import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { FOOD_SOURCES, scaled, type EntryOrigin, type Food } from '@swole/shared';
import { basisAmountText, basisCellUnit, basisToSI, energyText, grams, siToBasis, type DietUnits } from '../../../../features/diet/format';
import { isCatalogueFood, useDietUnits, useFood, useHideNumbers } from '../../../../features/diet/hooks';
import { ReportSheet } from '../../../../features/diet/ReportSheet';
import { tray } from '../../../../features/diet/tray';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { StatStrip } from '../../../../ui/StatStrip';
import { Display, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useDialog } from '../../../../ui/dialog/DialogHost';

const BASIS = 'basis';

/**
 * The portion sheet (lifestyle 2.10, D-1): household measures first ("1 katori", "2 roti"), then grams,
 * millilitres or units; the app's keypad for how many; energy, protein, carbohydrate and fat for that
 * amount as it is typed; Add puts it in the tray. The food's source and licence show (X-10), with
 * Report a value (D-13) and the user's own copy to correct.
 */
export default function PortionSheet() {
  const { food: id, origin } = useLocalSearchParams<{ food: string; origin?: EntryOrigin }>();
  const food = useFood(id ?? null)?.value ?? null;
  const t = useTheme();
  return (
    <Drawer
      heightRatio={t.size.drawer.lg}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{food ? (FOOD_SOURCES.find((s) => s.id === food.sourceId)?.attribution ?? 'Your food') : ' '}</Label>
          <Display size={t.type.title} numberOfLines={2}>
            {food?.current.name ?? ' '}
          </Display>
        </View>
      }
    >
      {food ? <Portion food={food} origin={origin ?? 'search'} /> : <Skeleton width="100%" height={t.size.skeleton.sheet} />}
    </Drawer>
  );
}

function Portion({ food, origin }: { food: Food; origin: EntryOrigin }) {
  const t = useTheme();
  const drawer = useDrawer();
  const dialog = useDialog();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const r = food.current;
  // Household measures first, then the food's other portions (a scoop, a serve).
  const portions = [...food.portions].sort((a, b) => Number(b.measureId != null) - Number(a.measureId != null));
  const [choice, setChoice] = useState<string>(portions[0]?.id ?? BASIS);
  const [count, setCount] = useState<number | null>(portions[0] ? 1 : r.basisAmount);
  const portion = portions.find((p) => p.id === choice) ?? null;
  const amount = count == null ? null : portion ? count * portion.basisAmount : count;
  const v = amount == null ? null : scaled(r.values, r, amount);
  const text = portion ? `${round1(count ?? 0)} × ${portion.label}` : amount != null ? basisAmountText(amount, r.basisUnit, units) : '';
  const add = () => {
    if (amount == null || amount <= 0 || !v) return;
    tray.add({ foodId: food.id, name: r.name, amount: portion ? null : amount, portionId: portion?.id ?? null, quantity: portion ? count : null, text, energyJ: v.energy_j ?? null, proteinG: v.protein_g ?? null, origin });
    drawer.close();
  };
  const own = !isCatalogueFood(food.id);
  return (
    <View style={{ flexGrow: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Portion">
        {portions.map((p) => (
          <Chip
            key={p.id}
            label={`${p.label} · ${basisAmountText(p.basisAmount, r.basisUnit, units)}`}
            active={choice === p.id}
            onPress={() => {
              setChoice(p.id);
              setCount(1);
            }}
          />
        ))}
        <Chip
          label={r.basisUnit === 'g' ? (units.food === 'oz' ? 'Ounces' : 'Grams') : r.basisUnit === 'ml' ? (units.fluid === 'fl_oz' ? 'Fluid ounces' : 'Millilitres') : 'Units'}
          active={choice === BASIS}
          onPress={() => {
            setChoice(BASIS);
            setCount(amount ?? r.basisAmount);
          }}
        />
      </View>
      <FieldFrame label={portion ? `How many ${portion.label.toLowerCase()}` : 'How much'}>
        <NumberCell
          key={choice}
          si={count == null ? undefined : portion ? count : basisToSI(count, r.basisUnit)}
          unit={portion ? null : basisCellUnit(r.basisUnit, units)}
          fraction={!!portion || r.basisUnit === 'unit'}
          locked={false}
          label={portion ? portion.label : 'Amount'}
          onType={(si) => setCount(si == null ? null : portion ? si : siToBasis(si, r.basisUnit))}
          onCommit={(si) => setCount(si == null ? null : portion ? si : siToBasis(si, r.basisUnit))}
        />
      </FieldFrame>
      <Macros v={v} units={units} hide={hide} />
      <PrimaryButton label={amount && amount > 0 ? `Add ${text}` : 'Add'} disabled={!amount || amount <= 0} onPress={add} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
        {own ? (
          <TextButton label="Change this food" onPress={() => drawer.close(() => router.push({ pathname: '/diet/food', params: { id: food.id } }))} />
        ) : (
          <>
            <TextButton label="Report a value" tone="muted" onPress={() => dialog.sheet((close) => <ReportSheet food={food} units={units} hide={hide} close={close} />)} />
            <TextButton label="Correct it in my copy" tone="muted" onPress={() => drawer.close(() => router.push({ pathname: '/diet/food', params: { copyOf: food.id } }))} />
          </>
        )}
      </View>
    </View>
  );
}

/** Energy, protein, carbohydrate and fat of the amount, as typed; a value the food doesn't list shows a dash. */
function Macros({ v, units, hide }: { v: ReturnType<typeof scaled> | null; units: DietUnits; hide: boolean }) {
  const g = (x: number | null | undefined) => (x == null ? '–' : grams(x));
  return (
    <StatStrip
      stats={[
        { label: 'Energy', value: v?.energy_j == null ? '–' : energyText(v.energy_j, units.energy, hide) },
        { label: 'Protein', value: g(v?.protein_g) },
        { label: 'Carbs', value: g(v?.carbohydrate_g) },
        { label: 'Fat', value: g(v?.fat_g) },
      ]}
    />
  );
}

const round1 = (x: number) => Math.round(x * 10) / 10;
