import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useBody } from '../../../../features/body/hooks';
import { useHideNumbers } from '../../../../features/diet/hooks';
import { useProfile } from '../../../../features/profile/data';
import { useLift } from '../../../../features/progress/hooks';
import { LiftOverTime } from '../../../../features/progress/LiftOverTime';
import { useHeld, useTrendRange } from '../../../../features/trends/range';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { Body } from '../../../../ui/Text';

/** Progress > a lift (lifestyle B-5): its estimated 1-rep max over the range, against your body weight on the same days. */
export default function LiftPage() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { units } = useProfile();
  const hide = useHideNumbers();
  const { range, rangeSwitch } = useTrendRange();
  const lift = useLift(id);
  const body = useHeld(useBody(range.to, range.days).data);
  if (!lift) {
    return (
      <Screen title="Lift">
        <Body tone="muted">No finished workout has this lift</Body>
      </Screen>
    );
  }
  return (
    <Screen title={lift.name}>
      <View style={{ gap: t.space.lg }}>
        {rangeSwitch}
        <LiftOverTime lift={lift} trend={body?.trend ?? []} from={range.from} to={range.to} units={units} hide={hide} />
        <NavList>
          <NavRow glyph="dumbbell" title="Exercise" onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: lift.id } })} />
        </NavList>
      </View>
    </Screen>
  );
}
