import { Stack } from 'expo-router';
import { useTheme } from '../../../theme/ThemeProvider';

export default function OnboardingLayout() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: t.colors.canvas } }} />;
}
