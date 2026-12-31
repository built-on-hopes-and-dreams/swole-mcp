import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body } from './Text';

/**
 * A line at the top of a page, in line with the text in the groups under it: something of the user's (a date, a
 * count, a note they wrote) or the one thing to do here. How the screen works goes in its header's `about`.
 */
export function PageNote({ children, centred }: { children?: ReactNode; /** Over a card whose own words stand in the middle. */ centred?: boolean }) {
  const t = useTheme();
  if (children === undefined || children === null || children === '') return null;
  return (
    <View style={{ paddingHorizontal: t.space.md, marginBottom: t.space.md }}>
      <Body tone="muted" style={centred ? { textAlign: 'center' } : undefined}>{children}</Body>
    </View>
  );
}
