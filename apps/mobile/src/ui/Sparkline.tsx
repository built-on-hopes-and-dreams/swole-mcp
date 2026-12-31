import { View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { Curve } from './Curve';

/**
 * A tiny trend line with no axes, in the accent: one value per session, oldest first. The last
 * point gets a dot so the eye lands on "now". One value is that dot at the end of a faint line, where the next ones will go.
 */
export function Sparkline({ values, width = 64, height = 24 }: { values: readonly number[]; width?: number; height?: number }) {
  const t = useTheme();
  const pad = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const xy = values.map((v, i) => {
    const x = pad + (values.length > 1 ? i / (values.length - 1) : 1) * (width - pad * 2);
    // A flat line sits in the middle instead of on the floor.
    const y = max === min ? height / 2 : height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const last = xy[xy.length - 1];
  if (!last) return <View style={{ width, height }} />;
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {xy.length > 1 ? <Curve points={xy} look={{ strokeWidth: 2 }} /> : <Line x1={pad} y1={last[1]} x2={last[0]} y2={last[1]} stroke={t.colors.edge} strokeWidth={2} strokeLinecap="round" />}
      <Circle cx={last[0]} cy={last[1]} r={3} fill={t.colors.accent} />
    </Svg>
  );
}
