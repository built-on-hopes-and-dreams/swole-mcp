import { useTheme } from '../theme/ThemeProvider';
import { usePlace } from './FormGroup';

/**
 * The ground of a value cell (ADR 0091): sunk into the card that holds it, or into a raised set row (`sunk`); on the
 * bare page, which is darker still, it is raised. A done set's cell has none.
 */
export function useCellFill({ locked, sunk }: { locked: boolean; sunk?: boolean }): string {
  const t = useTheme();
  const place = usePlace();
  if (locked) return 'transparent';
  return sunk ? t.colors.surface : place === 'none' ? t.colors.raised : t.colors.well;
}
