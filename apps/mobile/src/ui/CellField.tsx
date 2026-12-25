import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { outline } from './FieldFrame';
import { InfoButton } from './InfoButton';
import { SettingRow, ValueCell } from './SettingRow';
import { Label } from './Text';

/**
 * A number in a form: its name and one value cell (NumberCell), as small as the number needs. In a row the
 * name is on the left and the cell on the right, lined up with the rows around it; `stack` puts the name
 * above, for cells side by side in a grid. `active` marks a value worth a look (one read from a label).
 */
export function CellField({ label, about, error, active, stack, children }: { label: string; about?: string; error?: string | null; active?: boolean; stack?: boolean; children: ReactNode }) {
  const t = useTheme();
  const cell = (
    <View style={{ alignSelf: 'stretch' }}>
      {children}
      {/* Over the cell, which draws its own outline while it is typed in. */}
      {error || active ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: t.radius.sm, borderWidth: t.effects.stroke, borderColor: outline(t, { active, error: !!error }) }]} /> : null}
    </View>
  );
  if (!stack)
    return (
      <SettingRow label={label} about={about} error={error}>
        <ValueCell wide>{cell}</ValueCell>
      </SettingRow>
    );
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Label tone={error ? 'danger' : active ? 'accent' : 'muted'} style={{ flexShrink: 1 }}>{label}</Label>
        {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
      </View>
      {cell}
      {error ? <Label tone="danger" accessibilityLiveRegion="polite">{error}</Label> : null}
    </View>
  );
}
