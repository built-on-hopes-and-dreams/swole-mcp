import { View, type StyleProp, type TextStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { usePlace } from './FormGroup';
import { useProblemInView } from './keypad/KeypadScrollView';
import { textPad } from './nest';
import { Label } from './Text';

/** What is wrong with a part of a form that has no field of its own to say it; a Save that can't save goes to it. */
export function ProblemText({ text, style }: { text: string | null | undefined; style?: StyleProp<TextStyle> }) {
  const ref = useProblemInView(text);
  const t = useTheme();
  // Under a group's rows it starts where their words do, clear of the round corners.
  const inGroup = usePlace() === 'group';
  if (!text) return null;
  return (
    <View ref={ref} collapsable={false} style={inGroup && { paddingHorizontal: t.space.md, paddingBottom: textPad(t) }}>
      <Label tone="danger" style={style} accessibilityLiveRegion="polite">{text}</Label>
    </View>
  );
}
