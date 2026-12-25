import { useEffect, useRef, useState } from 'react';
import { TextInput } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useTextSpotlight } from './focus/textSpotlight';

/**
 * Free-text note with an accent rule (exercise notes, set notes). Each keystroke goes to `onType`
 * (the store's typing buffer, ADR 0013: renders nothing, applied before any other action), so
 * ticking a set or closing a sheet mid-typing never loses text. Blur and unmount store the trimmed
 * text via `onCommit`. A new `value` from outside replaces what is shown while the user hasn't typed. Inside a KeypadScrollView it
 * stays above the keyboard.
 */
export function NoteField({
  value,
  onType,
  onCommit,
  placeholder,
  autoFocus,
  spotlight,
}: {
  value: string;
  /** Every keystroke, cheaply. Defaults to onCommit. */
  onType?: (v: string) => void;
  onCommit: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  /** FocusDim group lit while focused (the rest of the screen fades back). */
  spotlight?: string;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState(value);
  const latest = useRef({ draft, value, onType: onType ?? onCommit, onCommit });
  latest.current = { draft, value, onType: onType ?? onCommit, onCommit };
  const commit = () => {
    const { draft: d, value: v, onCommit: c } = latest.current;
    if (d.trim() !== v) c(d.trim());
  };
  const change = (d: string) => {
    setDraft(d);
    latest.current = { ...latest.current, draft: d };
    latest.current.onType(d);
  };
  useEffect(() => commit, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Live (ADR 0030): a note changed from outside (an agent, another phone, an editor reloading
  // its draft) shows at once, unless the user has typed in the field since its text last matched
  // the note. Then their text stays, and saving it replaces the other change (the last save wins,
  // as everywhere in sync). The field's own commits come back equal and settle that.
  const base = useRef(value);
  useEffect(() => {
    const { draft: d } = latest.current;
    if (value === d.trim()) {
      base.current = value;
      return;
    }
    if (d.trim() !== base.current) return; // typed since: keep it
    base.current = value;
    setDraft(value);
    latest.current = { ...latest.current, draft: value };
  }, [value]);
  const focus = useTextSpotlight(spotlight, { onBlur: commit });

  return (
    <TextInput
      value={draft}
      onChangeText={change}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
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
