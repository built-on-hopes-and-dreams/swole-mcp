/**
 * Page push/pop for every native stack (ADR 0019). `ios_from_right`: the new page comes in from
 * the right while the old one slides a third to the left. On Android its timing and spring curve
 * come from plugins/withScreenTransitions.js; all of it runs on the UI thread, not in JavaScript.
 */
export const PAGE_ANIMATION = 'ios_from_right' as const;
