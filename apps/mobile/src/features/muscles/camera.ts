/**
 * How the body is looked at, once, for the renderer and for taps: it turns about its own upright axis
 * in front of a fixed eye, and the view can glide in on a place (`zoom`, `target`). Units are half the
 * body's height, its middle at 0, 0, 0; +y is up and +z comes out of the chest.
 */
export interface BodyView {
  /** Radians; 0 shows the front, π the back. */
  yaw: number;
  zoom: number;
  /** The place in the body (before it turns) that sits in the middle of the view. */
  target: readonly [number, number, number];
}

export const FRONT: BodyView = { yaw: 0, zoom: 1, target: [0, 0, 0] };

/** How close the view comes to what was tapped, so the next tap has room for one muscle. */
const CLOSE = 1.9;
/** How far the hands reach to a side of the middle, with room beside them. */
const REACH = 0.47;

/**
 * The view on a place that was tapped: closer, and up or down to its height, with the body still standing in the middle, both hands in
 * the frame, and no more air above the head or below the feet than when all of it shows. Turning it then turns it on the spot.
 */
export function closeUp(y: number, aspect: number): Pick<BodyView, 'zoom' | 'target'> {
  const zoom = Math.max(1, Math.min(CLOSE, aspect / (FIT * REACH)));
  const room = (1 - 1 / zoom) / FIT;
  return { zoom, target: [0, Math.max(-room, Math.min(room, y)), 0] };
}

/** How far away the eye is: far enough that hands and feet keep their size, near enough to look solid. */
export const EYE = 6;
/** The share of the view's height the whole body takes. */
const FIT = 0.95;
const NEAR = 3;
const FAR = 9;

const lens = (zoom: number) => FIT * EYE * zoom;

/** The place `p` of the body once it is turned by `yaw`. */
export function turned(p: readonly [number, number, number], yaw: number): [number, number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [c * p[0] + s * p[2], p[1], c * p[2] - s * p[0]];
}

/** The 4×4 matrix (column by column) that takes a place in the body to the screen. */
export function viewMatrix(v: BodyView, aspect: number): Float32Array {
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  const [tx, ty, tz] = turned(v.target, v.yaw);
  const fy = lens(v.zoom);
  const fx = fy / aspect;
  // Depth: 0 at NEAR to 1 at FAR, spread to −1…1; w is the distance from the eye.
  const a = -(FAR + NEAR) / (FAR - NEAR);
  const b = (-2 * FAR * NEAR) / (FAR - NEAR);
  // Distance from the eye = EYE − (z − tz).
  const z0 = EYE + tz;
  return new Float32Array([
    fx * c, 0, -s * a, s,
    0, fy, 0, 0,
    fx * s, 0, c * a, -c,
    -fx * tx, -fy * ty, -z0 * a + b, z0,
  ]);
}

export interface Ray {
  from: [number, number, number];
  to: [number, number, number];
}

/** The line of sight through a point of the view (`x`, `y` from its top left), in the body's own places. */
export function rayAt(x: number, y: number, width: number, height: number, v: BodyView): Ray {
  const f = lens(v.zoom);
  const dx = (((2 * x) / width - 1) * (width / height)) / f;
  const dy = (1 - (2 * y) / height) / f;
  const [tx, ty, tz] = turned(v.target, v.yaw);
  return { from: turned([tx, ty, tz + EYE], -v.yaw), to: turned([dx, dy, -1], -v.yaw) };
}
