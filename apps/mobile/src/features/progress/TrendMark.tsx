import Svg, { Path } from 'react-native-svg';
import { verdictOf } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { trendColor } from '../muscles/looks';

const SIZE = 12;
const UP = 'M6 2 L11 10 L1 10 Z';
const DOWN = 'M6 10 L1 2 L11 2 Z';

/** Which way strength goes, told by shape as well as colour (ADR 0122): up, down or a dash; only an outline where it is likely, not sure. */
export function TrendMark({ up }: { up: number }) {
  const t = useTheme();
  const color = trendColor(t, up);
  const says = verdictOf(up);
  const sure = says === 'up' || says === 'down';
  return (
    <Svg width={SIZE} height={SIZE} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {says === 'unclear' ? (
        <Path d="M2 6 L10 6" stroke={color} strokeWidth={t.effects.stroke * 1.5} strokeLinecap="round" />
      ) : (
        <Path d={says.endsWith('up') ? UP : DOWN} fill={sure ? color : 'none'} stroke={color} strokeWidth={t.effects.stroke} strokeLinejoin="round" />
      )}
    </Svg>
  );
}
