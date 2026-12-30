import { View } from 'react-native';
import { StepsTrend } from '../../../../features/diet/FoodTrends';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { useFoodWeeks } from '../../../../features/diet/useFoodWeeks';
import { useTrendRange } from '../../../../features/trends/range';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';

/** Steps (X-12) over the last weeks, against the step target. */
export default function StepsScreen() {
  const t = useTheme();
  const target = useLifestyleSettings()?.stepTarget ?? null;
  const { range, rangeSwitch } = useTrendRange();
  const food = useFoodWeeks(range);
  return (
    <Screen title="Steps">
      <View style={{ gap: t.space.lg }}>
        {rangeSwitch}
        {food ? <StepsTrend {...food} target={target} /> : <Skeleton width="100%" height={t.size.skeleton.foodCard} />}
      </View>
    </Screen>
  );
}
