import { useEffect, useRef, useState } from 'react';
import { TextInput } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Free-text note with an accent rule (exercise notes, set notes). Write-through (ADR 0011): every
 * keystroke goes to the store, so ticking a set or closing a sheet mid-typing never loses text.
 * Blur and unmount store the trimmed text. Inside a KeypadScrollView it stays above the keyboard.
 */
export function NoteField({
  value,
  onCommit,
  placeholder,
  autoFocus,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState(value);
  const latest = useRef({ draft, value, onCommit });
  latest.current = { draft, value, onCommit };
  const commit = () => {
    const { draft: d, value: v, onCommit: c } = latest.current;
    if (d.trim() !== v) c(d.trim());
  };
  const change = (d: string) => {
    setDraft(d);
    latest.current = { ...latest.current, draft: d };
    if (d !== latest.current.value) latest.current.onCommit(d);
  };
  useEffect(() => commit, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <TextInput
      value={draft}
      onChangeText={change}
      onBlur={commit}
      placeholder={placeholder}
      placeholderTextColor={t.colors.inkMuted}
      autoFocus={autoFocus}
      multiline
      style={{
        minHeight: 44,
        fontFamily: t.fonts.body,
        fontSize: 16,
        color: t.colors.ink,
        borderLeftWidth: 2,
        borderColor: t.colors.accent,
        paddingLeft: t.space.sm,
        paddingVertical: t.space.xs,
      }}
    />
  );
}
