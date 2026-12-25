import type { Theme } from '../../theme/ThemeProvider';
import { controlRadius } from '../nest';

/** What opens over the app on a field (a list, wheels, a hold menu): a raised panel, no outline, its chosen row a quiet pill. */
export const panelLook = (t: Theme) => ({ backgroundColor: t.colors.raised, borderRadius: t.radius.lg, borderCurve: 'continuous', overflow: 'hidden', boxShadow: `0 12px 40px ${t.colors.scrim}` }) as const;
/** The chosen row in such a panel, `space.nest` inside its edge. */
export const chosenLook = (t: Theme) => ({ borderRadius: controlRadius(t), backgroundColor: t.colors.line }) as const;
