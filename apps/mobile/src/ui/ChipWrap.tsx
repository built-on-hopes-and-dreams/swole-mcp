import type { PropsWithChildren } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { GroupRow } from './FormGroup';

/** Chips side by side, on as many lines as they need; a row of its own in a group. */
export function ChipWrap({ children, label }: PropsWithChildren<{ label?: string }>) {
  const t = useTheme();
  return (
    <GroupRow control>
      <View accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, paddingVertical: t.space.xs }}>
        {children}
      </View>
    </GroupRow>
  );
}
