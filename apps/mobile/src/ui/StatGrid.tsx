import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Columns } from './Columns';
import { StatCell, type Stat } from './StatStrip';
import { useOneSize } from './useOneSize';

/**
 * Stats two and two, in columns of one width and values of one size: a card's figures, or, with `onPick`, a choice of which of them the chart
 * under them draws. Each stands on a line; the picked one's is lit with its value, so picking moves nothing.
 */
export function StatGrid({ stats, picked, onPick }: { stats: readonly Stat[]; picked?: string; onPick?: (label: string) => void }) {
  const t = useTheme();
  const { size, onCell, measured } = useOneSize(stats.map((s) => s.value), t.type.stat, true);
  return (
    <View accessibilityRole={onPick ? 'radiogroup' : undefined}>
      {measured}
      <Columns of={2} gap={t.space.md} rowGap={t.space.sm}>
        {stats.map((s, i) => {
          const on = s.label === picked;
          const cell = <StatCell stat={onPick && on ? { ...s, tone: 'accent' } : s} size={size} heard={!onPick} />;
          const place = { onLayout: i ? undefined : onCell, style: { paddingVertical: t.space.sm } };
          return onPick ? (
            <Pressable key={s.label} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${s.label}, ${s.value}`} onPress={() => onPick(s.label)} onLayout={place.onLayout} style={{ ...place.style, borderBottomWidth: t.effects.stroke, borderBottomColor: on ? t.colors.accent : t.colors.line }}>
              {cell}
            </Pressable>
          ) : (
            <View key={s.label} {...place}>{cell}</View>
          );
        })}
      </Columns>
    </View>
  );
}
