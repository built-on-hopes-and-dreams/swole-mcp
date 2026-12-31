import type { TextInputProps, TextStyle } from 'react-native';
import { withAlpha } from '@swole/shared';
import type { Theme } from '../theme/ThemeProvider';

/** What typing looks like: the cursor and its handles in the accent, and marked words that still read through it. */
export const typingLook = (t: Theme): Pick<TextInputProps, 'selectionColor' | 'selectionHandleColor' | 'cursorColor'> => ({
  selectionColor: withAlpha(t.colors.accent, t.effects.marked),
  selectionHandleColor: t.colors.accent,
  cursorColor: t.colors.accent,
});

/** `grouped`: in a row of a FormGroup, where its name beside it is the same size. */
export const fieldTextStyle = (t: Theme, grouped = false): TextStyle => ({
  fontFamily: t.fonts.body,
  fontWeight: grouped ? '500' : '700',
  fontSize: t.type.body,
  color: t.colors.ink,
  paddingVertical: t.space.sm,
  // Android gives a text input side padding of its own; the box has it.
  paddingHorizontal: 0,
});
