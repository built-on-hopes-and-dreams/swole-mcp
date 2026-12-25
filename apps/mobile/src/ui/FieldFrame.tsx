import type { ComponentRef, PropsWithChildren, ReactNode, Ref } from 'react';
import { View, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme, type Theme } from '../theme/ThemeProvider';
import { InfoButton } from './InfoButton';
import { Body, Label } from './Text';

/**
 * The one look every form input shares: label on top, a value box in the color behind it with a soft outline,
 * then a hint or error line. The outline turns to the accent while it is being edited, to danger while it is
 * wrong. Field, SelectField, DateField, DurationField and
 * TimeField all render through this; a number is a cell, not a box (ui/CellField).
 */
export function FieldFrame({
  label,
  about,
  active,
  hint,
  error,
  right,
  labelRef,
  boxRef,
  children,
}: PropsWithChildren<{
  label: string;
  /** What it means or is used for, behind an ⓘ beside the name: the form itself only names things. */
  about?: string;
  active?: boolean;
  hint?: ReactNode;
  error?: string | null;
  /** Shown at the end of the label row (a counter, an age). */
  right?: ReactNode;
  labelRef?: Ref<ComponentRef<typeof View>>;
  boxRef?: Ref<ComponentRef<typeof View>>;
}>) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
          <View ref={labelRef} collapsable={false} style={{ flexShrink: 1 }}>
            <Label tone={error ? 'danger' : active ? 'accent' : 'muted'}>{label}</Label>
          </View>
          {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
        </View>
        {right}
      </View>
      <View ref={boxRef} collapsable={false} style={fieldBoxStyle(t, { active, error: !!error })}>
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

/** An input's outline: danger while it is wrong, also while it is edited; the accent while edited; else the hairline every divider has. */
export const outline = (t: Theme, s: { active?: boolean; error?: boolean }) => (s.error ? t.colors.danger : s.active ? t.colors.accent : t.colors.line);

export const fieldBoxStyle = (t: Theme, s: { active?: boolean; error?: boolean }): ViewStyle => {
  const width = s.active || s.error ? t.effects.stroke : t.effects.hairline;
  return {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.sm,
    minHeight: 44,
    // The text stays where it is when the outline thickens.
    paddingHorizontal: 13 - width,
    borderRadius: t.radius.sm,
    borderWidth: width,
    borderColor: outline(t, s),
  };
};

export const fieldTextStyle = (t: Theme): TextStyle => ({
  fontFamily: t.fonts.body,
  fontWeight: '700',
  fontSize: 16,
  color: t.colors.ink,
  paddingVertical: t.space.sm,
  // Android gives a text input side padding of its own; the box has it.
  paddingHorizontal: 0,
});
