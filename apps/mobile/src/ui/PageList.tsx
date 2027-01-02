import { useEffect, useRef } from 'react';
import { FlatList, type FlatListProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { useOverlayInset } from './overlayInset';

/**
 * The list that fills a page which doesn't scroll itself (Screen with `scroll={false}`): its last row scrolls clear of the footer or
 * whatever floats there. `of` is what was asked of it (the search, the filters): the answer to another question starts at its first row.
 */
export function PageList<T>({ contentContainerStyle, of = '', ...p }: FlatListProps<T> & { of?: string }) {
  const t = useTheme();
  const overlay = useOverlayInset();
  const list = useRef<FlatList<T>>(null);
  const shown = useRef(of);
  useEffect(() => {
    if (shown.current === of) return;
    shown.current = of;
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [of]);
  return <FlatList ref={list} keyboardShouldPersistTaps="handled" {...p} contentContainerStyle={[contentContainerStyle, { paddingBottom: overlay + t.space.lg }]} />;
}
