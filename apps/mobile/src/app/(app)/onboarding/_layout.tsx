import { Stack } from 'expo-router';
import { useTheme } from '../../../theme/ThemeProvider';
import { PAGE_ANIMATION } from '../../../navigation/transitions';

export default function OnboardingLayout() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, animation: PAGE_ANIMATION, contentStyle: { backgroundColor: t.colors.canvas } }} />;
}
