import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useKeyboardLift } from './covered';

/** The keyboard's height as empty space, at the end of a list that reaches the bottom of the window: its last rows can scroll clear. */
export function KeyboardSpace() {
  const lift = useKeyboardLift();
  const style = useAnimatedStyle(() => ({ height: lift.value }));
  return <Animated.View style={style} />;
}
