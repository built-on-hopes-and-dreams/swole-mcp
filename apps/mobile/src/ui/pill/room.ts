import { PILL_H } from './pill';

/** Where the tabs' pill stands: clear of the phone's own buttons or bar, and off the edge on a phone with neither. */
export const pillBottom = (safeBottom: number, gap: number) => Math.max(safeBottom, gap) + gap;
/** How far what stands on the pill goes down when it goes away: into its place. */
export const pillDrop = (gap: number) => PILL_H + gap;
