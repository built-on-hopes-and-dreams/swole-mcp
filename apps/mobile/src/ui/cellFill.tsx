import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { outline } from './FieldFrame';
import { usePlace } from './FormGroup';

/**
 * The ground of a value cell (ADR 0091): sunk into the card that holds it, or into a raised set row (`sunk`). Alone on
 * the page it is outlined, as every lone input is (FieldFrame). A done set's cell has none.
 */
export function useCellFill({ locked, sunk }: { locked: boolean; sunk?: boolean }): { fill: string; outlined: boolean } {
  const t = useTheme();
  const place = usePlace();
  const outlined = !locked && !sunk && place === 'none';
  return { fill: locked || outlined ? 'transparent' : sunk ? t.colors.surface : t.colors.well, outlined };
}

/** A lone cell's outline at rest. It lies under the cell, which draws its own while it is typed in. */
export function CellOutline() {
  const t = useTheme();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: t.radius.field, borderWidth: t.effects.hairline, borderColor: outline(t, {}) }]} />;
}
