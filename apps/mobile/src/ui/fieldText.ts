import type { TextStyle } from 'react-native';
import type { Theme } from '../theme/ThemeProvider';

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
