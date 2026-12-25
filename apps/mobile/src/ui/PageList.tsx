import { FlatList, type FlatListProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useOverlayInset } from './overlayInset';

/** The list that fills a page which doesn't scroll itself (Screen with `scroll={false}`): its last row scrolls clear of the footer or whatever floats there. */
export function PageList<T>({ contentContainerStyle, ...p }: FlatListProps<T>) {
  const t = useTheme();
  const overlay = useOverlayInset();
  return <FlatList keyboardShouldPersistTaps="handled" {...p} contentContainerStyle={[contentContainerStyle, { paddingBottom: overlay + t.space.lg }]} />;
}
