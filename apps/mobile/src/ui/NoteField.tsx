import { useEffect, useRef, useState } from 'react';
import { TextInput } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Free-text note with an accent rule (exercise notes, set notes). Keeps its own draft and commits
 * on blur or when it unmounts (a sheet dismissed mid-typing still saves).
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
  useEffect(() => commit, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <TextInput
      value={draft}
      onChangeText={setDraft}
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
