/** Height of a value cell in a set row (typed, duration). One number so rows line up and stay compact. */
export const CELL_H = 36;
/** A cell sunk into a set's row (`well`), and the row's round check: slimmer, so a workout's sets fit on a screen. */
export const WELL_H = 28;
/** How far a finger may miss a well, up and down and to the sides: its touch reaches half-way to the next row and the next cell. */
export const WELL_SLOP = { top: 6, bottom: 6, left: 4, right: 4 } as const;

/**
 * Text in a box whose height is fixed (a set row's cell, a keypad key, a menu row the finger is
 * tracked over) follows the phone's text size up to this many times, then stops, so it is never cut
 * off. Everything else has no fixed height and grows with its text. `test/text-fit.test.mjs` checks both.
 */
export const FIXED_TEXT_MAX = 1.4;
/** The same for two lines in one cell: the set box's number over its rest. */
export const TWO_LINE_TEXT_MAX = 1.2;
/** A native field's font size within that (it takes the phone's text size itself). */
export const cellFontSize = (size: number, fontScale: number) => (size * Math.min(fontScale, FIXED_TEXT_MAX)) / fontScale;
/** What an empty input on a card says: a place to fill in, never a value (a 0 would read as none). */
export const EMPTY = 'Add';
/** Width of one value in a settings row (ui/SettingRow), so the cells of a form line up; a length of time ("1:02:30") or a measurement ("5 10.1") needs more. */
export const VALUE_W = 72;
export const VALUE_W_WIDE = 96;
