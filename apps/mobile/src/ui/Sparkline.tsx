import { View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/**
 * A tiny trend line with no axes, in the accent: one value per session, oldest first. The last
 * point gets a dot so the eye lands on "now". Fewer than two values draws nothing but keeps the space, so rows line up.
 */
export function Sparkline({ values, width = 64, height = 24 }: { values: readonly number[]; width?: number; height?: number }) {
  const t = useTheme();
  if (values.length < 2) return <View style={{ width, height }} />;
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const xy = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (width - pad * 2);
    // A flat line sits in the middle instead of on the floor.
    const y = max === min ? height / 2 : height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const last = xy[xy.length - 1]!;
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Polyline points={xy.map(([x, y]) => `${x},${y}`).join(' ')} fill="none" stroke={t.colors.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={last[0]} cy={last[1]} r={3} fill={t.colors.accent} />
    </Svg>
  );
}
