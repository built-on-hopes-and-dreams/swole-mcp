import { useWindowDimensions } from 'react-native';
import { useTheme, type Theme } from '../theme/ThemeProvider';

/** The space between a page's content and the phone's edges, everywhere (ui/Screen). */
export const pageEdge = (t: Theme) => t.space.md;

/** How wide a page's content is: for what is measured before it is drawn (a chart, a shelf's cards, a photo). */
export function usePageWidth(): number {
  const t = useTheme();
  return useWindowDimensions().width - pageEdge(t) * 2;
}

/** How wide the inside of a card on the page is (ui/Card). */
export function useCardWidth(): number {
  return usePageWidth() - useTheme().space.md * 2;
}
