import { totalWork, type SideWork } from './sides.ts';
import { topLevelGroupIdOf, type MuscleSlug } from './slugs.ts';

/**
 * The corners of the muscle radar, clockwise from the top: every top-level group is in exactly one, so
 * nothing trained is left out, and few enough to read on a phone (eighteen groups are not). Neighbours
 * on the chart are neighbours on the body.
 */
export const RADAR_AXES = [
  { id: 'chest', label: 'Chest', groups: ['chest'] },
  { id: 'shoulders', label: 'Shoulders', groups: ['shoulders'] },
  { id: 'arms', label: 'Arms', groups: ['biceps', 'triceps', 'forearms'] },
  { id: 'core', label: 'Core', groups: ['abs', 'obliques'] },
  { id: 'quads', label: 'Quads', groups: ['quads'] },
  { id: 'calves', label: 'Lower legs', groups: ['calves', 'shin'] },
  { id: 'hamstrings', label: 'Hamstrings', groups: ['hamstrings'] },
  { id: 'hips', label: 'Hips', groups: ['glutes', 'abductors', 'adductors', 'hip-flexors'] },
  { id: 'back', label: 'Back', groups: ['lats', 'upper-back', 'traps', 'neck', 'lower-back'] },
] as const;
export type RadarAxisId = (typeof RADAR_AXES)[number]['id'];

export interface RadarValue {
  id: RadarAxisId;
  label: string;
  /** The axis's part of all the work, 0–1. */
  share: number;
}

const AXIS_OF = new Map<string, RadarAxisId>(RADAR_AXES.flatMap((a) => a.groups.map((g) => [g, a.id] as const)));

/** The radar corner a top-level group belongs to. */
export function radarAxisOf(groupId: string): RadarAxisId {
  const axis = AXIS_OF.get(groupId);
  if (!axis) throw new Error(`${groupId} is on no radar axis`);
  return axis;
}

/** How the work (per leaf muscle) divides over the radar's corners. All zero when there was none. */
export function radarOf(work: ReadonlyMap<MuscleSlug, SideWork>): RadarValue[] {
  const sums = new Map<RadarAxisId, number>();
  let total = 0;
  for (const [slug, sides] of work) {
    const v = totalWork(sides);
    const axis = radarAxisOf(topLevelGroupIdOf(slug));
    sums.set(axis, (sums.get(axis) ?? 0) + v);
    total += v;
  }
  return RADAR_AXES.map((a) => ({ id: a.id, label: a.label, share: total > 0 ? (sums.get(a.id) ?? 0) / total : 0 }));
}
