import { View, type PressableProps } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { AnimatedPressable, usePressed } from './energy';
import { Label } from './Text';
import { useTooltip } from './float/Tooltip';
import { haptic } from '../lib/haptics';

/**
 * Round glyph-only action for tight rows (card actions). Holding it shows its label as a tooltip
 * above the button, on the top layer (ADR 0039), until the finger lifts; a tap just acts. `badge`
 * puts short text next to the glyph (e.g. the shared rest, "1:30"). Screen readers get `label`. With `hold`, holding it opens
 * something of its own instead (who cheered), which a screen reader finds as an action by its name; a hold is never a tap.
 */
export function IconAction({
  glyph,
  label,
  badge,
  tone = 'ink',
  active,
  size = 36,
  tip: said = label,
  hold,
  ...p
}: Omit<PressableProps, 'style' | 'children'> & { glyph: GlyphSlot; label: string; badge?: string; tone?: 'ink' | 'danger'; active?: boolean; size?: number; /** What holding it says, when not its label. */ tip?: string; hold?: { label: string; open: () => void } }) {
  const t = useTheme();
  const tip = useTooltip(said);
  const press = usePressed(t, {
    onPressIn: p.onPressIn,
    onPressOut: (e) => {
      tip.hide();
      p.onPressOut?.(e);
    },
  });
  // Active (a rest time set, a note written) lights in the accent (ADR 0032).
  const color = tone === 'danger' ? t.colors.danger : active ? t.colors.accent : t.colors.ink;
  return (
    <View ref={tip.ref} collapsable={false}>
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active }}
        accessibilityActions={hold ? [{ name: 'hold', label: hold.label }] : undefined}
        onAccessibilityAction={hold ? (e) => e.nativeEvent.actionName === 'hold' && hold.open() : undefined}
        hitSlop={4}
        delayLongPress={350}
        {...p}
        {...press.handlers}
        onLongPress={() => {
          haptic('card');
          if (hold) hold.open();
          else tip.show();
        }}
        style={[
          {
            height: size,
            minWidth: size,
            paddingHorizontal: badge ? 8 : 0,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            borderRadius: t.radius.pill,
            backgroundColor: press.pressed ? t.colors.line : active && tone !== 'danger' ? t.colors.accentSoft : t.colors.raised,
          },
          press.style,
        ]}
      >
        <Glyph name={glyph} size={16} color={color} />
        {badge ? <Label style={{ color, fontVariant: ['tabular-nums'] }}>{badge}</Label> : null}
      </AnimatedPressable>
    </View>
  );
}
