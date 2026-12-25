import type { Theme } from '../../theme/ThemeProvider';
import { controlRadius, inner } from '../nest';

/** What opens over the app on a field (a list, wheels, a hold menu): a raised panel, no outline, with the field's own corners, so a list lies on its field edge to edge. */
export const panelLook = (t: Theme) => ({ backgroundColor: t.colors.panel, borderRadius: controlRadius(t), borderCurve: 'continuous', overflow: 'hidden', boxShadow: `0 12px 40px ${t.colors.shade}` }) as const;
/** The chosen row in such a panel, `space.nest` inside its edge, on the same corner center. */
export const chosenLook = (t: Theme) => ({ borderRadius: inner(controlRadius(t), t.space.nest), backgroundColor: t.colors.accentSoft }) as const;
