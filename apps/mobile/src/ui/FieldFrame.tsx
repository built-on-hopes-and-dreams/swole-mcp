import type { ComponentRef, PropsWithChildren, ReactNode, Ref } from 'react';
import { View, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme, type Theme } from '../theme/ThemeProvider';
import { Body, Label } from './Text';

/**
 * The one look every form input shares: mono label on top, underlined (or filled) value box, then a hint or
 * error line. Field, SelectField, QuantityField and DateField all render through this, so a theme
 * change (or a design change) touches one file.
 */
export function FieldFrame({
  label,
  active,
  hint,
  error,
  right,
  labelRef,
  boxRef,
  disabled,
  filled,
  children,
}: PropsWithChildren<{
  label: string;
  active?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** Shown at the end of the label row (lock glyph, counter). */
  right?: ReactNode;
  labelRef?: Ref<ComponentRef<typeof View>>;
  boxRef?: Ref<ComponentRef<typeof View>>;
  disabled?: boolean;
  /** A filled box, like the value cells beside it, instead of the underline. */
  filled?: boolean;
}>) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View ref={labelRef} collapsable={false}>
          <Label tone={error ? 'danger' : active ? 'accent' : 'muted'}>{label}</Label>
        </View>
        {right}
      </View>
      <View ref={boxRef} collapsable={false} style={fieldBoxStyle(t, { active, error: !!error, disabled, filled })}>
        {children}
      </View>
      {error ? (
        <Body tone="danger" style={{ fontSize: 13 }} accessibilityLiveRegion="polite">{error}</Body>
      ) : hint ? (
        typeof hint === 'string' ? <Body tone="muted" style={{ fontSize: 13 }}>{hint}</Body> : hint
      ) : null}
    </View>
  );
}

export const fieldBoxStyle = (t: Theme, s: { active?: boolean; error?: boolean; disabled?: boolean; filled?: boolean }): ViewStyle => ({
  flexDirection: 'row',
  alignItems: 'center',
  gap: t.space.sm,
  minHeight: 48,
  ...(s.filled
    ? { paddingHorizontal: t.space.md, borderRadius: t.radius.sm, backgroundColor: t.colors.raised, borderWidth: t.effects.stroke, borderColor: s.error ? t.colors.danger : s.active ? t.colors.accent : 'transparent' }
    : { borderBottomWidth: s.active ? 2 : 1, borderBottomColor: s.error ? t.colors.danger : s.active ? t.colors.accent : t.colors.edge }),
  opacity: s.disabled ? 0.6 : 1,
});

export const fieldTextStyle = (t: Theme): TextStyle => ({
  fontFamily: t.fonts.body,
  fontSize: 20,
  color: t.colors.ink,
  paddingVertical: t.space.sm,
});
