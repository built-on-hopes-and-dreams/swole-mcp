import { ActivityIndicator, View, type PressableProps, type ViewStyle } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { haptic } from '../lib/haptics';
import { FIXED_TEXT_MAX } from './cellSize';
import { AnimatedPressable, accentFill, glow, usePressed } from './energy';
import { Caps, Display } from './Text';

/**
 * The screen's focal action (ADR 0032): the accent gradient with its glow, a poster-type label,
 * a spring when pressed and a firm haptic when it fires.
 */
export function PrimaryButton({ label, busy, disabled, onPress, style, ...p }: Omit<PressableProps, 'style'> & { label: string; busy?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  const off = disabled || busy;
  const press = usePressed(t, p);
  return (
    <AnimatedPressable
      {...p}
      {...press.handlers}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={(e) => {
        haptic('go');
        onPress?.(e);
      }}
      style={[
        {
          ...accentFill(t, press.pressed),
          ...(off ? null : glow(t, press.pressed ? 'sm' : 'lg')),
          opacity: off ? 0.45 : 1,
          paddingHorizontal: t.space.lg,
          minHeight: 56,
          paddingVertical: t.space.xs,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: t.space.md,
          borderRadius: t.radius.sm,
        },
        style,
        press.style,
      ]}
    >
      <Display size={24} tone="onAccent" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flexShrink: 1 }}>
        {label}
      </Display>
      {busy ? <ActivityIndicator color={t.colors.onAccent} /> : <Glyph name="arrow.forward" color={t.colors.onAccent} size={22} />}
    </AnimatedPressable>
  );
}

/** Outlined row with a provider/feature glyph and a bold caps label; it springs when pressed. */
export function OutlineButton({ label, glyph, busy, style, ...p }: Omit<PressableProps, 'style'> & { label: string; glyph: GlyphSlot; busy?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  const press = usePressed(t, p);
  return (
    <AnimatedPressable
      {...p}
      {...press.handlers}
      disabled={p.disabled || busy}
      accessibilityRole="button"
      style={[
        {
          borderWidth: t.effects.stroke,
          borderColor: press.pressed ? t.colors.accent : t.colors.edge,
          backgroundColor: press.pressed ? t.colors.raised : 'transparent',
          minHeight: 56,
          paddingVertical: t.space.xs,
          paddingHorizontal: t.space.md,
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.space.md,
          borderRadius: t.radius.sm,
          opacity: p.disabled ? 0.45 : 1,
        },
        style,
        press.style,
      ]}
    >
      <Glyph name={glyph} size={22} />
      <Caps adjustsFontSizeToFit minimumFontScale={0.75} style={{ flex: 1 }}>{label}</Caps>
      <View>{busy ? <ActivityIndicator color={t.colors.ink} /> : null}</View>
    </AnimatedPressable>
  );
}

/**
 * Compact button for sheets and secondary actions, label centred in bold caps. `solid` fills it:
 * with the accent gradient and its glow for the accent tone, flat for the others.
 */
export function GhostButton({
  label,
  tone = 'ink',
  solid,
  glyph,
  style,
  ...p
}: Omit<PressableProps, 'style'> & { label: string; tone?: 'ink' | 'accent' | 'danger'; solid?: boolean; glyph?: GlyphSlot; style?: ViewStyle }) {
  const t = useTheme();
  const press = usePressed(t, p);
  const color = { ink: t.colors.ink, accent: t.colors.accent, danger: t.colors.danger }[tone];
  const fg = solid ? t.colors.onAccent : color;
  const fill: ViewStyle = solid
    ? tone === 'accent'
      ? { ...accentFill(t, press.pressed), ...(p.disabled ? null : glow(t, 'md')) }
      : { backgroundColor: color }
    : { backgroundColor: press.pressed ? (tone === 'accent' ? t.colors.accentSoft : t.colors.raised) : 'transparent' };
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...p}
      {...press.handlers}
      style={[
        {
          minHeight: 48,
          paddingVertical: t.space.xs,
          borderRadius: t.radius.sm,
          borderWidth: solid ? 0 : t.effects.stroke,
          borderColor: tone === 'ink' ? (press.pressed ? t.colors.ink : t.colors.edge) : color,
          ...fill,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: t.space.sm,
          paddingHorizontal: t.space.md,
          opacity: p.disabled ? 0.45 : press.pressed && solid && tone !== 'accent' ? 0.85 : 1,
        },
        style,
        press.style,
      ]}
    >
      {glyph ? <Glyph name={glyph} size={18} color={fg} /> : null}
      <Caps maxFontSizeMultiplier={FIXED_TEXT_MAX} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: fg, flexShrink: 1 }}>{label}</Caps>
    </AnimatedPressable>
  );
}
