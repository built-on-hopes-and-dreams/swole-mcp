import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { InfoButton } from './InfoButton';
import { useProblemInView } from './keypad/KeypadScrollView';
import { SettingRow, ValueCell } from './SettingRow';
import { Label, NameOver } from './Text';

/**
 * A number in a form: its name and one value cell (NumberCell), as small as the number needs. In a row the
 * name is on the left and the cell on the right, lined up with the rows around it; `stack` puts the name
 * above, for cells side by side in a grid. `active` lights the name of a value worth a look (one read from a label).
 */
export function CellField({ label, about, hint, error, active, stack, children }: { label: string; about?: string; hint?: string; error?: string | null; active?: boolean; stack?: boolean; children: ReactNode }) {
  const t = useTheme();
  const problem = useProblemInView(stack ? error : null);
  const cell = (
    <View style={{ alignSelf: 'stretch' }}>
      {children}
      {/* Over the cell, which draws its own outline while it is typed in. */}
      {error ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: t.radius.field, borderWidth: t.effects.stroke, borderColor: t.colors.danger }]} /> : null}
    </View>
  );
  if (!stack)
    return (
      <SettingRow label={label} about={about} hint={hint} error={error}>
        <ValueCell wide>{cell}</ValueCell>
      </SettingRow>
    );
  return (
    <View ref={problem} collapsable={false} style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <NameOver tone={error ? 'danger' : active ? 'accent' : 'muted'} style={{ flexShrink: 1 }}>{label}</NameOver>
        {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
      </View>
      {cell}
      {error ? <Label tone="danger" accessibilityLiveRegion="polite">{error}</Label> : null}
    </View>
  );
}
