import type { ThemeTokens } from '@swole/shared';

/** The numbers are the same in every use of the theme, art or not. */
type Theme = Pick<ThemeTokens, 'radius' | 'space'>;

/**
 * Rounded things inside rounded things share the center of their corner (ADR 0074), so the space between the two
 * curves is the same all the way round. Everything here follows from two theme values: a card's corner (`radius.lg`)
 * and the gap around a control tucked into it (`space.nest`).
 */

/** The corner of what lies `gap` inside a corner of `outer`. */
export const inner = (outer: number, gap: number) => Math.max(0, outer - gap);

/** A control tucked into a card's corner (an input, a switch, a button, the chosen row of an open list): its corner… */
export const controlRadius = (t: Theme) => inner(t.radius.lg, t.space.nest);
/** …and the height that makes it a full pill. */
export const controlHeight = (t: Theme) => 2 * controlRadius(t);
/** A row that holds one such control with the gap around it: a group of one row is itself a pill. */
export const rowHeight = (t: Theme) => 2 * t.radius.lg;

/**
 * Text in a card or a row stands as far from its top and bottom as from its sides, so it never crowds the rounded corner:
 * the space Apple's own grouped lists keep. One line then fills a row's height; more make it taller. A control is
 * tucked closer (above), because its own corner follows the card's.
 */
export const textPad = (t: Theme) => t.space.md;

/** What takes a control from a card's padding out to the gap: a margin, below zero. */
export const tuck = (t: Theme) => t.space.nest - t.space.md;
/** The same for a pill `height` tall in the middle of a row: as far from the row's end as from its edges. */
export const tuckEnd = (t: Theme, height: number) => (rowHeight(t) - height) / 2 - t.space.md;
