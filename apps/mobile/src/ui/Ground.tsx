import { Image, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * What a theme's page is made of (Atlas's creased map), behind all that is on it (ADR 0099). It stands still while the page
 * scrolls, so scrolling costs what it does without one. The size of the window whatever it lies in, so it never jumps
 * from page to page; `scale` for a page drawn in small.
 */
export function Ground({ scale = 1 }: { scale?: number }) {
  const { ground } = useTheme();
  const { width, height } = useWindowDimensions();
  if (!ground) return null;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
      <Image source={ground} resizeMode="cover" fadeDuration={0} style={{ width: width * scale, height: height * scale }} />
    </View>
  );
}
