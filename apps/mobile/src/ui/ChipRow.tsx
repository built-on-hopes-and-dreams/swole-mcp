import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Chips on one line that scroll sideways, so however many there are they take one row (ADR 0039).
 * `bleed`: the page's side padding, so the row runs to the screen edges and scrolls under them while
 * its first chip still lines up with the page.
 */
export function ChipRow({ children, bleed = 0, accessibilityLabel }: { children: ReactNode; bleed?: number; accessibilityLabel?: string }) {
  const t = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={accessibilityLabel}
      style={{ marginHorizontal: -bleed, flexGrow: 0 }}
      contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingHorizontal: bleed }}
    >
      {children}
    </ScrollView>
  );
}
