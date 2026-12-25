import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { accentFill } from './energy';
import { Label } from './Text';

/**
 * One amount against its target, as a labelled bar (protein, carbs, fat, fibre on a day): the name and "82 / 140 g"
 * over a thin bar in the accent gradient. Past the target the whole bar is the amount, the part above the target
 * softer after a small gap, and the figure is lit, never red (X-6); a screen reader says "above target". With no target the bar compares
 * the amount with `most`, the largest beside it, in a quiet gray; with neither there is no bar. `tall`: a bar that stands alone.
 */
export function TargetBar({ label, value, target, most = 0, text, tall }: { label: string; value: number; target: number | null; most?: number; text: string; tall?: boolean }) {
  const t = useTheme();
  const full = target ? Math.max(value, target) : most;
  const above = target !== null && value > target;
  const reached = full > 0 ? (above ? target : value) / full : 0;
  return (
    <View style={{ gap: t.space.xs }} accessible accessibilityLabel={`${label}, ${text}${above ? ', above target' : ''}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space.xs }}>
        <Label numberOfLines={1}>{label}</Label>
        <Label tone={above ? 'accent' : 'muted'} numberOfLines={1}>
          {text}
        </Label>
      </View>
      {full > 0 ? (
        <View style={{ flexDirection: 'row', gap: above ? t.effects.stroke : 0, height: tall ? t.space.sm + t.space.xs : t.effects.rail, borderRadius: t.radius.pill, backgroundColor: above ? 'transparent' : t.colors.raised, overflow: 'hidden' }}>
          <View style={{ width: above ? undefined : `${reached * 100}%`, flex: above ? reached : undefined, borderRadius: t.radius.pill, ...(target ? accentFill(t) : { backgroundColor: t.colors.inkMuted }) }} />
          {above ? <View style={{ flex: 1 - reached, borderRadius: t.radius.pill, backgroundColor: t.colors.over }} /> : null}
        </View>
      ) : null}
    </View>
  );
}
