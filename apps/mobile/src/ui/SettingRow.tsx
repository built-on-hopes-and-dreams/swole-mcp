import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { CELL_H, VALUE_W, VALUE_W_CLOCK } from './cellSize';
import { InfoButton } from './InfoButton';
import { Body, Label } from './Text';

/**
 * One compact setting: its name on the left, its value cells (NumberCell, DurationCell) or tick on the
 * right, nothing under them but an error. `about` puts what it means behind an info button, so the row
 * only names the thing.
 */
export function SettingRow({ label, about, error, onPress, children }: { label: string; about?: string; /** For a tick: the name toggles it too. */ onPress?: () => void; error?: string | null; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: CELL_H }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
          {onPress ? (
            // The tick beside it is the control a screen reader gets.
            <Pressable onPress={onPress} hitSlop={8} style={{ flexShrink: 1 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <Body>{label}</Body>
            </Pressable>
          ) : (
            <Body style={{ flexShrink: 1 }}>{label}</Body>
          )}
          {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
        </View>
        {children}
      </View>
      {error ? <Label tone="danger" style={{ textAlign: 'right' }} accessibilityLiveRegion="polite">{error}</Label> : null}
    </View>
  );
}

/** The width of one value in a SettingRow: every cell of a form lines up. */
export function ValueCell({ clock, children }: { clock?: boolean; children: ReactNode }) {
  return <View style={{ width: clock ? VALUE_W_CLOCK : VALUE_W }}>{children}</View>;
}
