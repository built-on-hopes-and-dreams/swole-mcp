import type { ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/** A box's own share of its width (padding, outline), and what a time box adds (the arrow and its gap). */
const BOX_W = 27;
const ARROW_W = 26;
/** The text each must hold at the phone's normal text size: a word ("Breakfast"), a time ("10:30 PM", "1:02:30"). */
const WORD_W = 78;
const TIME_W = 60;

/**
 * A text field and a time that belong together (a meal and its hour, a checkpoint and its words): side by
 * side while both hold their text at the phone's text size, one under the other where they would not.
 */
export function FieldPair({ text, time, timeFirst }: { text: ReactNode; time: ReactNode; timeFirst?: boolean }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const words = <View key="text" style={{ flexGrow: 1, flexBasis: BOX_W + WORD_W * fontScale }}>{text}</View>;
  const clock = <View key="time" style={{ flexGrow: timeFirst ? 0 : 1, flexBasis: BOX_W + ARROW_W + TIME_W * fontScale }}>{time}</View>;
  return <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>{timeFirst ? [clock, words] : [words, clock]}</View>;
}
