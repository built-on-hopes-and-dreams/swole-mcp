import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Card, CardActions, CardTitle } from '../../ui/Card';
import { GhostButton } from '../../ui/Button';
import { TextButton } from '../../ui/TextButton';
import { Label } from '../../ui/Text';
import { waterText, type DietUnits } from './format';
import { IntakeChart, type FoodDay } from './IntakeChart';

/**
 * Today's food at a glance (lifestyle 2.10 Lifestyle tab): the day's chart (IntakeChart), water as dots
 * of the user's glass, and Log food. Pure: the screen passes the day.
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
  /** Tap a dot: `add` a glass, or take the last one back. */
  onWater: (add: boolean | 'bottle') => void;
}) {
  const t = useTheme();
  const target = day.target;
  const glasses = glassM3 ? Math.round(day.waterM3 / glassM3) : 0;
  const goalGlasses = glassM3 && target?.waterM3 ? Math.max(1, Math.round(target.waterM3 / glassM3)) : null;
  const dots = Math.max(goalGlasses ?? 0, glasses + 1);
  return (
    <Card gap="md">
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel="Open food for this day" style={{ gap: t.space.md }}>
        <CardTitle title="Food" aside={day.kind === 'training' ? 'Training day' : day.kind === 'rest' ? 'Rest day' : 'Fasting day'} />
        <IntakeChart day={day} units={units} hide={hide} />
        {!target ? <Label>No targets yet. Set them on the food day.</Label> : null}
      </Pressable>
      <View style={{ gap: t.space.xs }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label>Water</Label>
          <Label tone="ink">{`${waterText(day.waterM3, units)}${target?.waterM3 ? ` / ${waterText(target.waterM3, units)}` : ''}`}</Label>
        </View>
        {glassM3 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel={`${glasses} glasses`}>
            {Array.from({ length: dots }, (_, i) => {
              const full = i < glasses;
              return (
                <Pressable
                  key={i}
                  onPress={() => onWater(!full)}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={full ? 'Take back a glass of water' : 'Log a glass of water'}
                  style={{ width: t.space.lg, height: t.space.lg, borderRadius: t.radius.pill, borderWidth: t.effects.stroke, borderColor: full ? t.colors.accent : t.colors.edge, backgroundColor: full ? t.colors.accent : 'transparent' }}
                />
              );
            })}
          </View>
        ) : (
          <Label>Set your glass size in Profile, Lifestyle to log water in taps.</Label>
        )}
        {bottleM3 ? <TextButton label={`Add a bottle (${waterText(bottleM3, units)})`} glyph="plus" onPress={() => onWater('bottle')} /> : null}
      </View>
      <CardActions>
        <GhostButton label="Log food" tone="accent" solid style={{ flex: 1 }} onPress={onLog} />
      </CardActions>
    </Card>
  );
});
