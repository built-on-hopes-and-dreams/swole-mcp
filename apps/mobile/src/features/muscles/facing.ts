/** Which side of itself the body shows. */
import { NO_WORK, totalWork, type MuscleSlug, type SideWork } from '@swole/shared';
import type { BodyMesh } from './bodyFile';
import { groupOf, type Chosen } from './selection';

/** A little turned, so it reads as a solid body. */
const TILT = 0.35;

/** What is seen best from behind (body.test.ts looks): whole groups, and single muscles of the groups seen from the front. */
const BEHIND: ReadonlySet<string> = new Set([
  ...['lats', 'upper-back', 'traps', 'lower-back', 'triceps', 'hamstrings', 'glutes', 'calves'],
  ...['rear-delt', 'infraspinatus', 'teres-minor', 'supraspinatus', 'gluteus-medius', 'adductor-magnus', 'deep-neck-extensors', 'splenius'],
  ...['extensor-carpi-radialis-brevis', 'extensor-carpi-radialis-longus', 'extensor-carpi-ulnaris-humeral', 'extensor-carpi-ulnaris-ulnar', 'extensor-digitorum', 'extensor-digiti-minimi', 'flexor-carpi-ulnaris-ulnar'],
]);

/** A muscle of the calves that shows beside the shin. */
const IN_FRONT: ReadonlySet<string> = new Set(['tibialis-posterior']);

/** The side that something chosen by its name is seen from. */
export const sideOf = (c: Chosen): number => ((BEHIND.has(groupOf(c)) || (c.kind === 'muscle' && BEHIND.has(c.slug))) && !(c.kind === 'muscle' && IN_FRONT.has(c.slug)) ? Math.PI + TILT : TILT);

/** It opens on the side that did more of the work. */
export function facing(mesh: BodyMesh, work: ReadonlyMap<MuscleSlug, SideWork>): number {
  let front = 0;
  for (const m of mesh.muscles) front += totalWork(work.get(m.slug) ?? NO_WORK) * Math.sign(m.box[2]! + m.box[5]!);
  return front < 0 ? Math.PI + TILT : TILT;
}
