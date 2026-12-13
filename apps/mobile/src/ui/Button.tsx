import { ActivityIndicator, Pressable, View, type PressableProps, type ViewStyle } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Body, Display } from './Text';

/** Solid accent slab with poster type: one per screen, the focal action. */
export function PrimaryButton({ label, busy, disabled, ...p }: PressableProps & { label: string; busy?: boolean }) {
  const t = useTheme();
  const off = disabled || busy;
  return (
    <Pressable
      {...p}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => ({
        backgroundColor: t.colors.accent,
        opacity: off ? 0.45 : 1,
        transform: [{ translateY: pressed ? 2 : 0 }],
        paddingHorizontal: t.space.lg,
        height: 64,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderRadius: t.radius.sm,
      })}
    >
      <Display size={30} tone="onAccent">{label}</Display>
      {busy ? <ActivityIndicator color={t.colors.onAccent} /> : <Glyph name="arrow.forward" color={t.colors.onAccent} size={26} />}
    </Pressable>
  );
}

/** Outlined row with a provider/feature glyph. */
export function OutlineButton({ label, glyph, busy, ...p }: PressableProps & { label: string; glyph: GlyphSlot; busy?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      {...p}
      disabled={p.disabled || busy}
      accessibilityRole="button"
      style={({ pressed }) => ({
        borderWidth: 1.5,
        borderColor: pressed ? t.colors.ink : t.colors.line,
        backgroundColor: pressed ? t.colors.surface : 'transparent',
        height: 56,
        paddingHorizontal: t.space.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        borderRadius: t.radius.sm,
        opacity: p.disabled ? 0.45 : 1,
      })}
    >
      <Glyph name={glyph} size={22} />
      <Body weight="500" style={{ flex: 1 }}>{label}</Body>
      <View>{busy ? <ActivityIndicator color={t.colors.ink} /> : null}</View>
    </Pressable>
  );
}

/** Compact outlined (or solid) button for sheets and secondary actions. Label centred. */
export function GhostButton({
  label,
  tone = 'ink',
  solid,
  glyph,
  style,
  ...p
}: Omit<PressableProps, 'style'> & { label: string; tone?: 'ink' | 'accent' | 'danger'; solid?: boolean; glyph?: GlyphSlot; style?: ViewStyle }) {
  const t = useTheme();
  const color = { ink: t.colors.ink, accent: t.colors.accent, danger: t.colors.danger }[tone];
  const fg = solid ? t.colors.canvas : color;
  return (
    <Pressable
      accessibilityRole="button"
      {...p}
      style={({ pressed }) => [
        {
          height: 52,
          borderRadius: t.radius.sm,
          borderWidth: 1.5,
          borderColor: tone === 'ink' && !solid ? t.colors.line : color,
          backgroundColor: solid ? color : pressed ? t.colors.surface : 'transparent',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: t.space.sm,
          paddingHorizontal: t.space.md,
          opacity: p.disabled ? 0.45 : pressed && solid ? 0.85 : 1,
        },
        style,
      ]}
    >
      {glyph ? <Glyph name={glyph} size={18} color={fg} /> : null}
      <Display size={22} style={{ color: fg }}>{label}</Display>
    </Pressable>
  );
}
