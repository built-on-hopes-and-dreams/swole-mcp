import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Card, CardActions, CardTitle } from '../../ui/Card';
import { GhostButton } from '../../ui/Button';
import { RoundButton } from '../../ui/RoundButton';
import { TargetBar } from '../../ui/TargetBar';
import { Label } from '../../ui/Text';
import { cupText, waterText, type DietUnits } from './format';
import { IntakeChart, type FoodDay } from './IntakeChart';

/** Add a glass or a bottle, or take back what was drunk last. */
export type WaterStep = 'glass' | 'bottle' | 'back';

/**
 * Today's food at a glance (lifestyle 2.10 Lifestyle tab): the day's chart (IntakeChart), water as
 * a bar with the user's glass and bottle to add, and Log food. Pure: the screen passes the day.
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
}: {
  day: FoodDay;
  units: DietUnits;
  hide: boolean;
  glassM3: number | null;
  bottleM3: number | null;
  onOpen: () => void;
  onLog: () => void;
  onWater: (what: WaterStep) => void;
}) {
  const t = useTheme();
  const target = day.target;
  return (
    <Card gap="md">
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Opens food for this day" style={{ gap: t.space.md }}>
        <CardTitle title="Food" aside={day.kind === 'training' ? 'Training day' : day.kind === 'rest' ? 'Rest day' : 'Fasting day'} />
        <IntakeChart day={day} units={units} hide={hide} />
        {!target ? <Label>No targets yet. Set them on the food day.</Label> : null}
      </Pressable>
      <Water day={day} units={units} glassM3={glassM3} bottleM3={bottleM3} onWater={onWater} />
      <CardActions>
        <GhostButton label="Log food" tone="accent" solid style={{ flex: 1 }} onPress={onLog} />
      </CardActions>
    </Card>
  );
});

/** Water against the day's target, a tap for each cup the user has set, and one to take the last back. */
function Water({ day, units, glassM3, bottleM3, onWater }: { day: FoodDay; units: DietUnits; glassM3: number | null; bottleM3: number | null; onWater: (what: WaterStep) => void }) {
  const t = useTheme();
  const goal = day.target?.waterM3 ?? null;
  const cups = [
    { what: 'glass', m3: glassM3 },
    { what: 'bottle', m3: bottleM3 },
  ] as const;
  return (
    <View style={{ gap: t.space.sm + t.space.xs }}>
      <TargetBar label="Water" value={day.waterM3} target={goal} text={`${waterText(day.waterM3, units)}${goal ? ` / ${waterText(goal, units)}` : ''}`} tall />
      {glassM3 || bottleM3 ? (
        <View style={{ flexDirection: 'row', gap: t.space.nest }}>
          {cups.map(({ what, m3 }) => (m3 ? <GhostButton key={what} glyph={what} label={cupText(m3, units)} accessibilityLabel={`Log a ${what} of water, ${cupText(m3, units)}`} style={{ flex: 1 }} onPress={() => onWater(what)} /> : null))}
          <RoundButton glyph="undo" accessibilityLabel="Take back the last water" disabled={day.water.length === 0} onPress={() => onWater('back')} />
        </View>
      ) : (
        <Label>Set your glass size in Profile, Lifestyle to log water in taps.</Label>
      )}
    </View>
  );
}
