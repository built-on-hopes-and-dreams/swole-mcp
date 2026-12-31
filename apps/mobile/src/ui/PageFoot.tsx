import { Image, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { footFade } from './energy';

/** From this height on, what the phone keeps at its foot is its three buttons, not the thin line of its gestures, dp. */
const BUTTONS_FROM = 32;

/**
 * The page's end behind the phone's own buttons: the page's colour, or its ground, runs on there and what is on the page does not, so no word
 * ever stands behind a button. `always`: also under the gesture line, where something floats over it (the tabs).
 */
export function PageFoot({ always }: { always?: boolean }) {
  const t = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  if (!always && bottom < BUTTONS_FROM) return null;
  const place = { position: 'absolute', left: 0, right: 0, bottom: 0 } as const;
  if (!t.ground) return <View pointerEvents="none" style={{ ...place, height: bottom + t.space.lg, ...footFade(t, t.space.lg) }} />;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ ...place, height: bottom, overflow: 'hidden' }}>
      <Image source={t.ground} resizeMode="cover" fadeDuration={0} style={{ position: 'absolute', bottom: 0, width, height }} />
    </View>
  );
}
