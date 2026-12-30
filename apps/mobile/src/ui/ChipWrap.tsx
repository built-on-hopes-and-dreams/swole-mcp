import type { PropsWithChildren } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { GroupRow } from './FormGroup';
import { Label } from './Text';

/** Chips side by side, on as many lines as they need; a row of its own in a group. `title`: their name, shown above them. */
export function ChipWrap({ children, label, title }: PropsWithChildren<{ label?: string; title?: string }>) {
  const t = useTheme();
  return (
    <GroupRow control>
      {title ? <Label accessibilityRole="header">{title}</Label> : null}
      <View accessibilityLabel={label ?? title} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, paddingVertical: t.space.xs }}>
        {children}
      </View>
    </GroupRow>
  );
}
