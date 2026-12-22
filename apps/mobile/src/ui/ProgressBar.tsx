import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';

/** A thin determinate bar, 0 → 1, filled with the accent gradient: downloads and other long jobs with a known end. */
export function ProgressBar({ value, accessibilityLabel }: { value: number; accessibilityLabel: string }) {
  const t = useTheme();
  const v = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
      style={{ height: t.size.line, borderRadius: t.radius.pill, backgroundColor: t.colors.raised, overflow: 'hidden' }}
    >
      <View style={{ width: `${v * 100}%`, height: '100%', borderRadius: t.radius.pill, ...accentFill(t) }} />
    </View>
  );
}
