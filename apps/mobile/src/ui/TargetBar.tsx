import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { Label } from './Text';

/**
 * One amount against its target, as a labelled bar (protein, carbohydrate, fat on a day): the name
 * and "82 / 140 g" over a thin bar in the accent gradient. Past the target the bar stays full and the
 * figure says "above target" (X-6: never red). `value` null: hidden (hide numbers) or unknown.
 */
export function TargetBar({ label, value, target, text }: { label: string; value: number | null; target: number | null; text: string }) {
  const t = useTheme();
  const share = value != null && target ? value / target : 0;
  return (
    <View style={{ gap: t.space.xs, flex: 1 }} accessible accessibilityLabel={`${label}, ${text}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.xs }}>
        <Label numberOfLines={1}>{label}</Label>
        <Label tone="ink" numberOfLines={1}>
          {text}
        </Label>
      </View>
      <View style={{ height: t.effects.rail, borderRadius: t.radius.pill, backgroundColor: t.colors.raised, overflow: 'hidden' }}>
        <View style={{ width: `${Math.min(1, share) * 100}%`, height: '100%', borderRadius: t.radius.pill, ...accentFill(t) }} />
      </View>
    </View>
  );
}
