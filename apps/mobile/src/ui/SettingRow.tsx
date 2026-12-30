import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { CELL_H, VALUE_W, VALUE_W_WIDE } from './cellSize';
import { GroupRow, usePlace } from './FormGroup';
import { useProblemInView } from './keypad/KeypadScrollView';
import { InfoButton } from './InfoButton';
import { tuckEnd } from './nest';
import { Body, Label } from './Text';

/**
 * One compact setting: its name on the left, its value cells (NumberCell, DurationCell) on the
 * right, nothing under them but an error. `about` puts what it means behind an info button, so the row
 * only names the thing.
 */
export function SettingRow({ label, about, hint, error, children }: { label: string; about?: string; /** Something about this value worth a look (where it was read from). */ hint?: string; error?: string | null; children: ReactNode }) {
  const t = useTheme();
  const grouped = usePlace() === 'group';
  const problem = useProblemInView(error);
  return (
    <GroupRow control>
    <View ref={problem} collapsable={false} style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: CELL_H, marginRight: grouped ? tuckEnd(t, CELL_H) : 0 }}>
        {/* Its own space above and below, for a name of two lines beside cells that stand closer. */}
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.xs, paddingVertical: grouped ? t.space.sm : 0 }}>
          <Body style={{ flexShrink: 1 }}>{label}</Body>
          {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
        </View>
        {children}
      </View>
      {hint && !error ? <Label tone="accent" style={{ textAlign: 'right', paddingBottom: grouped ? t.space.sm : 0 }}>{hint}</Label> : null}
      {error ? <Label tone="danger" style={{ textAlign: 'right', paddingBottom: grouped ? t.space.sm : 0 }} accessibilityLiveRegion="polite">{error}</Label> : null}
    </View>
    </GroupRow>
  );
}

/** The width of one value in a SettingRow: every cell of a form lines up. */
export function ValueCell({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return <View style={{ width: wide ? VALUE_W_WIDE : VALUE_W }}>{children}</View>;
}
