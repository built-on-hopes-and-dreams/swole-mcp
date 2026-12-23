import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { FieldFrame, fieldTextStyle } from './FieldFrame';

export type FieldProps = TextInputProps & {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  right?: ReactNode;
  /** Rendered inside the box before / after the text (prefix, unit symbol, status glyph). */
  leading?: ReactNode;
  trailing?: ReactNode;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** Text input in the shared field frame; the rule lights up in the accent on focus. */
export function Field({ label, hint, error, right, leading, trailing, ref, editable = true, ...p }: FieldProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <FieldFrame label={label} active={focused} hint={hint} error={error} right={right} disabled={!editable}>
      {leading}
      <TextInput
        accessibilityLabel={label}
        {...p}
        ref={ref}
        editable={editable}
        onFocus={(e) => { setFocused(true); p.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); p.onBlur?.(e); }}
        placeholderTextColor={t.colors.inkMuted}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        style={[fieldTextStyle(t), { flex: 1 }, p.style]}
      />
      {trailing}
    </FieldFrame>
  );
}
