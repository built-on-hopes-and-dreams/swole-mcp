import { View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

export type MedalRank = 1 | 2 | 3;
export const MEDAL_NAMES = { 1: 'Gold', 2: 'Silver', 3: 'Bronze' } as const;

/** The theme colour of a medal. */
export function useMedalColor(rank: MedalRank) {
  const t = useTheme();
  return rank === 1 ? t.colors.gold : rank === 2 ? t.colors.silver : t.colors.bronze;
}

/**
 * A record medal (ADR 0024): gold, silver or bronze, with an optional count beside it ("3"). The
 * colour and the art come from the theme. Screen readers hear "Gold medal" or "3 gold medals".
 */
export function Medal({ rank, size = 16, count, heard = true }: { rank: MedalRank; size?: number; count?: number; /** False inside something that already says it. */ heard?: boolean }) {
  const color = useMedalColor(rank);
  const name = MEDAL_NAMES[rank].toLowerCase();
  return (
    <View
      accessible={heard}
      importantForAccessibility={heard ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!heard}
      accessibilityRole="image"
      accessibilityLabel={count != null ? `${count} ${name} ${count === 1 ? 'medal' : 'medals'}` : `${MEDAL_NAMES[rank]} medal`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
    >
      <Glyph name="medal" size={size} color={color} />
      {count != null ? <Label style={{ color, fontSize: Math.max(11, size * 0.8), fontVariant: ['tabular-nums'] }}>{count}</Label> : null}
    </View>
  );
}
