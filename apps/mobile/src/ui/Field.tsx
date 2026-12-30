import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { EMPTY } from './cellSize';
import { FieldFrame, fieldTextStyle } from './FieldFrame';
import { usePlace } from './FormGroup';

export type FieldProps = TextInputProps & {
  label: string;
  about?: string;
  hint?: ReactNode;
  error?: string | null;
  right?: ReactNode;
  /** Rendered inside the box before / after the text (prefix, unit symbol, status glyph). */
  leading?: ReactNode;
  trailing?: ReactNode;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** Text input in the shared field frame; its outline lights up in the accent on focus. */
export function Field({ label, about, hint, error, right, leading, trailing, ref, editable = true, ...p }: FieldProps) {
  const t = useTheme();
  const grouped = usePlace() !== 'none';
  const [focused, setFocused] = useState(false);
  return (
    <FieldFrame label={label} about={about} active={focused} hint={hint} error={error} right={right}>
      {leading}
      <TextInput
        accessibilityLabel={label}
        {...p}
        ref={ref}
        editable={editable}
        onFocus={(e) => { setFocused(true); p.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); p.onBlur?.(e); }}
        // In a row of a card it has no box of its own: the word says there is something to fill in.
        placeholder={p.placeholder ?? (grouped ? EMPTY : undefined)}
        placeholderTextColor={t.colors.inkMuted}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        style={[fieldTextStyle(t, grouped), { flex: 1 }, p.style]}
      />
      {trailing}
    </FieldFrame>
  );
}
