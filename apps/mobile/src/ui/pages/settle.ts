/**
 * Where a strip of side-by-side pages comes to rest when a sideways drag ends: the next page when the
 * drag passed a third of the width or was a flick, else the same one; never past either end. A flick
 * against the drag goes back. Runs on the UI thread; shared by SwipePages and the muscles box.
 */
export function settledPage({ at, count, dragged, velocity, width }: { at: number; count: number; dragged: number; velocity: number; width: number }): number {
  'worklet';
  const flick = Math.abs(velocity) > 400 ? -Math.sign(velocity) : 0;
  const far = Math.abs(dragged) > width / 3 ? -Math.sign(dragged) : 0;
  return Math.min(count - 1, Math.max(0, at + (flick || far)));
}

/** The strip's offset under the finger; past either end it resists instead of following. */
export function draggedOffset({ at, count, dragged, width }: { at: number; count: number; dragged: number; width: number }): number {
  'worklet';
  const base = -at * width;
  const next = base + dragged;
  return next > 0 || next < -width * (count - 1) ? base + dragged * 0.25 : next;
}
