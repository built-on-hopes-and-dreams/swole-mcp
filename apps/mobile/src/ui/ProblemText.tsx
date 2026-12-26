import { View, type StyleProp, type TextStyle } from 'react-native';
import { useProblemInView } from './keypad/KeypadScrollView';
import { Label } from './Text';

/** What is wrong with a part of a form that has no field of its own to say it; a Save that can't save goes to it. */
export function ProblemText({ text, style }: { text: string | null | undefined; style?: StyleProp<TextStyle> }) {
  const ref = useProblemInView(text);
  if (!text) return null;
  return (
    <View ref={ref} collapsable={false}>
      <Label tone="danger" style={style} accessibilityLiveRegion="polite">{text}</Label>
    </View>
  );
}
