import { Children, useEffect, useRef, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Chips on one line that scroll sideways, so however many there are they take one row (ADR 0039).
 * `bleed`: the page's side padding, so the row runs to the screen edges and scrolls under them while
 * its first chip still lines up with the page. `shown`: the place of the chip the row slides to when it
 * is chosen somewhere else (the muscles under a finger on the 3D body).
 */
export function ChipRow({ children, bleed = 0, accessibilityLabel, shown }: { children: ReactNode; bleed?: number; accessibilityLabel?: string; shown?: number }) {
  const t = useTheme();
  const row = useRef<ScrollViewInstance>(null);
  const starts = useRef(new Map<number, number>());
  const slide = () => {
    const x = shown === undefined ? undefined : starts.current.get(shown);
    if (x !== undefined) row.current?.scrollTo({ x: Math.max(0, x - bleed - t.space.lg), animated: true });
  };
  useEffect(slide, [shown]);
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={accessibilityLabel}
      style={{ marginHorizontal: -bleed, flexGrow: 0 }}
      contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingHorizontal: bleed }}
    >
      {shown === undefined
        ? children
        : Children.map(children, (chip, i) => (
            <View
              onLayout={(e) => {
                starts.current.set(i, e.nativeEvent.layout.x);
                if (i === shown) slide();
              }}
            >
              {chip}
            </View>
          ))}
    </ScrollView>
  );
}
