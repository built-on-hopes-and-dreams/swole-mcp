import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { toSI } from '@swole/shared';
import { Card, CardTitle } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { ChipGrid } from '../../ui/ChipGrid';
import { useDialog } from '../../ui/dialog/DialogHost';
import { SheetTitle } from '../../ui/SheetTitle';
import { IconButton } from '../../ui/IconButton';
import { TargetBar } from '../../ui/TargetBar';
import { Label } from '../../ui/Text';
import { cupText, waterText, type DietUnits } from './format';
import { IntakeChart, type FoodDay } from './IntakeChart';

/** Add a glass or a bottle, or take back what was drunk last. */
export type WaterStep = 'glass' | 'bottle' | 'back';

/**
 * Today's food at a glance (lifestyle 2.10 Lifestyle tab): the day's chart (IntakeChart), water as
 * a bar with the user's glass and bottle to add (their glass is picked with the first one), and Log food. Pure: the screen passes the day.
 */
export const FoodCard = memo(function FoodCard({
  day,
  units,
  hide,
  glassM3,
  bottleM3,
  onOpen,
  onLog,
  onWater,
  onGlass,
  onSizes,
}: {
  day: FoodDay;
  units: DietUnits;
  hide: boolean;
  glassM3: number | null;
  bottleM3: number | null;
  onOpen: () => void;
  onLog: () => void;
  onWater: (what: WaterStep) => void;
  /** The size of their glass, picked with the first one they drink. */
  onGlass: (m3: number) => void;
  /** The glass and bottle themselves, to change. */
  onSizes: () => void;
}) {
  const t = useTheme();
  const target = day.target;
  return (
    <Card gap="md">
      <CardTitle title="Food" note={day.kind === 'training' ? 'Training day' : day.kind === 'rest' ? 'Rest day' : 'Fasting day'} aside={<Chip active glyph="plus" label="Log food" onPress={onLog} />} />
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Opens food for this day" style={{ gap: t.space.md }}>
        <IntakeChart day={day} units={units} hide={hide} />
        {!target ? <Label>No targets yet. Set them on the food day.</Label> : null}
      </Pressable>
      <Water day={day} units={units} glassM3={glassM3} bottleM3={bottleM3} onWater={onWater} onGlass={onGlass} onSizes={onSizes} />
    </Card>
  );
});

/** Water against the day's target, a tap for each cup the user has set, and one to take the last back. */
function Water({ day, units, glassM3, bottleM3, onWater, onGlass, onSizes }: { day: FoodDay; units: DietUnits; glassM3: number | null; bottleM3: number | null; onWater: (what: WaterStep) => void; onGlass: (m3: number) => void; onSizes: () => void }) {
  const t = useTheme();
  const dialog = useDialog();
  const goal = day.target?.waterM3 ?? null;
  const cups = [
    { what: 'glass', m3: glassM3 },
    { what: 'bottle', m3: bottleM3 },
  ] as const;
  return (
    <View style={{ gap: t.space.sm }}>
      <TargetBar label="Water" value={day.waterM3} target={goal} text={`${waterText(day.waterM3, units)}${goal ? ` / ${waterText(goal, units)}` : ''}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.sm }}>
        {cups.map(({ what, m3 }) => (m3 ? <Chip key={what} active glyph={what} label={cupText(m3, units)} accessibilityLabel={`Log a ${what} of water, ${cupText(m3, units)}`} onPress={() => onWater(what)} /> : null))}
        {glassM3 || bottleM3 ? null : <Chip active glyph="plus" label="Water" onPress={() => dialog.sheet((close) => <GlassSheet units={units} onPick={(m3) => close(() => onGlass(m3))} />)} />}
        {day.water.length ? <Chip glyph="undo" label="Undo" accessibilityLabel="Take back the last water" onPress={() => onWater('back')} /> : null}
        {/* A mark alone, at the row's end: the three cups fill the row. */}
        <View style={{ marginLeft: 'auto' }}>
          <IconButton glyph="edit" size={t.type.mark} accessibilityLabel="Glass and bottle sizes" onPress={onSizes} />
        </View>
      </View>
    </View>
  );
}

const GLASSES = { l: [0.0002, 0.00025, 0.0003, 0.0005], ml: [0.0002, 0.00025, 0.0003, 0.0005], fl_oz: [8, 12, 16, 20].map((n) => toSI('fl_oz', n)) };

/** The first water, before a glass has a size: the one picked is logged, and is a tap from then on. */
function GlassSheet({ units, onPick }: { units: DietUnits; onPick: (m3: number) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Water" glyph="glass" title="Your glass" />
      <ChipGrid chips={GLASSES[units.fluid].map((m3) => ({ key: String(m3), label: cupText(m3, units), onPress: () => onPick(m3) }))} />
    </View>
  );
}
