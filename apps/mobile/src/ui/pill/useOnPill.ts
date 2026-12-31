import { useAnimatedStyle } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import { pillAway } from './pill';
import { pillDrop } from './room';

/** What stands on the tabs' pill (a running workout, an update, an Undo) goes down with it, into its place. */
export function useOnPill(on: boolean) {
  const drop = pillDrop(useTheme().space.sm);
  return useAnimatedStyle(() => ({ transform: [{ translateY: on ? pillAway.value * drop : 0 }] }), [on, drop]);
}
