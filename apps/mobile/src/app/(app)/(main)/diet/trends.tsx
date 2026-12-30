import { View } from 'react-native';
import { FoodTrends } from '../../../../features/diet/FoodTrends';
import { pinnedNutrients } from '../../../../features/diet/DayParts';
import { today } from '../../../../features/diet/days';
import { useDietUnits, useHideNumbers, useLifestyleSettings, useNutritionPlans } from '../../../../features/diet/hooks';
import { useFoodWeeks } from '../../../../features/diet/useFoodWeeks';
import { useTrendRange } from '../../../../features/trends/range';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';

/** Food > Trends (lifestyle 2.9): intake, protein and nutrients over the last weeks. */
export default function FoodTrendsScreen() {
  const t = useTheme();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const pinned = pinnedNutrients(useNutritionPlans(today()).data, useLifestyleSettings());
  const { range, rangeSwitch } = useTrendRange();
  const food = useFoodWeeks(range);
  return (
    <Screen title="Food trends">
      <View style={{ gap: t.space.lg }}>
        {rangeSwitch}
        {food ? <FoodTrends {...food} units={units} hide={hide} pinned={pinned} /> : <Skeleton width="100%" height={t.size.skeleton.foodCard} />}
      </View>
    </Screen>
  );
}
