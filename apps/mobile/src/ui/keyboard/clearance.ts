/** The arithmetic of staying clear of the keyboard (ui/keyboard/covered). RN-free. */

/** How far a sheet can rise before its top would pass `top` (the status bar and a gap). */
export const sheetRoom = (windowHeight: number, top: number, sheetHeight: number): number => Math.max(0, windowHeight - top - sheetHeight);

/**
 * The gap a field keeps above the keyboard, as KeyboardAwareScrollView's `bottomOffset`: what stands on
 * the keyboard (a pinned footer), plus air, less what the field's sheet rises by itself. The library
 * takes the field's place before a sheet moves, so without `rises` the content would scroll that much too far.
 */
export const fieldClearance = (o: { air: number; footer?: number; rises?: number }): number => o.air + (o.footer ?? 0) - (o.rises ?? 0);
