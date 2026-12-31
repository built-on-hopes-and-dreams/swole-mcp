import { useEffect, useRef, useState } from 'react';
import { TextInput, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { FieldFrame, fieldBoxStyle } from './FieldFrame';
import { fieldTextStyle } from './fieldText';
import { usePlace } from './FormGroup';
import { Body, Label } from './Text';
import { useTextSpotlight } from './focus/textSpotlight';

const LINE_H = 22;

/**
 * Free-text note (exercise notes, set notes) in the box every input has; `label` names it in a form, a card leaves that to the placeholder. Each keystroke goes to `onType`
 * (the store's typing buffer, ADR 0013: renders nothing, applied before any other action), so
 * ticking a set or closing a sheet mid-typing never loses text. Blur and unmount store the trimmed
 * text via `onCommit`. A new `value` from outside replaces what is shown while the user hasn't typed. Inside a KeypadScrollView it
 * stays above the keyboard.
 */
export function NoteField({
  label,
  value,
  onType,
  onCommit,
  placeholder,
  autoFocus,
  spotlight,
  lines,
}: {
  label?: string;
  value: string;
  /** Every keystroke, cheaply. Defaults to onCommit. */
  onType?: (v: string) => void;
  onCommit: (v: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  /** FocusDim group lit while focused (the rest of the screen fades back). */
  spotlight?: string;
  /** Always this many lines tall, a longer note moving inside it (a sheet that keeps its height). Left out, it grows with its text. */
  lines?: number;
}) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const grouped = usePlace() !== 'none';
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

  const input = (
    <TextInput
      // The outline's own width is taken off its height, so it stays the same box when that thickens.
      value={draft}
      onChangeText={change}
      onFocus={() => {
        setFocused(true);
        focus.onFocus?.();
      }}
      onBlur={() => {
        setFocused(false);
        focus.onBlur?.();
      }}
      placeholder={placeholder}
      placeholderTextColor={t.colors.inkMuted}
      selectionColor={t.colors.accent}
      cursorColor={t.colors.accent}
      accessibilityLabel={label ?? 'Note'}
      autoFocus={autoFocus}
      multiline
      style={[fieldTextStyle(t, true), { flex: 1 }, lines ? { height: lines * LINE_H * fontScale + 2 * (t.space.sm + t.effects.stroke - (focused ? t.effects.stroke : t.effects.hairline)), lineHeight: LINE_H, textAlignVertical: 'top' } : null]}
    />
  );
  if (label)
    return (
      <FieldFrame label={label} active={focused}>
        {input}
      </FieldFrame>
    );
  return <View style={fieldBoxStyle(t, { active: focused, look: grouped ? 'filled' : 'outlined' })}>{input}</View>;
}

/** A note where it is only read (a pinned one, a finished workout's): the same box; `mark` says which note it is. */
export function NoteBox({ text, mark }: { text: string; mark?: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${mark ?? 'Note'}: ${text}`} style={fieldBoxStyle(t, { look: 'outlined' })}>
      {mark ? <Label tone="accent">{mark}</Label> : null}
      <Body tone="muted" style={{ flex: 1, paddingVertical: t.space.sm }}>
        {text}
      </Body>
    </View>
  );
}
