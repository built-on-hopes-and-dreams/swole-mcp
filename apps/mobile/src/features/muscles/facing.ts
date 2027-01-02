/** Which side of itself the body shows. */
import { NO_WORK, totalWork, type MuscleSlug, type SideWork } from '@swole/shared';
import type { BodyMesh } from './bodyFile';

/** A little turned, so it reads as a solid body. */
const TILT = 0.35;

/** The groups seen best from behind (body.test.ts looks). */
const BEHIND: ReadonlySet<string> = new Set(['lats', 'upper-back', 'traps', 'lower-back', 'triceps', 'hamstrings', 'glutes', 'calves']);

/** The side a group chosen by its name is seen from. */
export const sideOf = (group: string): number => (BEHIND.has(group) ? Math.PI + TILT : TILT);

/** It opens on the side that did more of the work. */
export function facing(mesh: BodyMesh, work: ReadonlyMap<MuscleSlug, SideWork>): number {
  let front = 0;
  for (const m of mesh.muscles) front += totalWork(work.get(m.slug) ?? NO_WORK) * Math.sign(m.box[2]! + m.box[5]!);
  return front < 0 ? Math.PI + TILT : TILT;
}
