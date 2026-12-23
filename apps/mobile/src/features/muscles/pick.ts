/** Which muscles a tap goes through, nearest first (ADR 0067). */
import { PICK_TRIANGLES, type BodyMesh } from './bodyFile';
import { rayAt, type BodyView } from './camera';

export interface Hit {
  /** The muscle's number in the mesh. */
  muscle: number;
  /** Where the line of sight meets it, in the camera's units. */
  at: [number, number, number];
}

const UNIT = 32767;

/** Does the line o + t·d (t ≥ 0) pass through the box at `b[i…i+5]`? `inv` is 1 / d. */
function crosses(b: Int16Array, i: number, o: Float64Array, inv: Float64Array): boolean {
  let near = 0;
  let far = Infinity;
  for (let k = 0; k < 3; k++) {
    const a = (b[i + k]! - o[k]!) * inv[k]!;
    const c = (b[i + k + 3]! - o[k]!) * inv[k]!;
    // On a line parallel to the box's sides 0 × ∞ is not a number; those comparisons are false, which keeps the box.
    if (Math.min(a, c) > near) near = Math.min(a, c);
    if (Math.max(a, c) < far) far = Math.max(a, c);
  }
  return near <= far;
}

/** Every muscle the line of sight through (`x`, `y`) meets, each at its first surface, nearest first. */
export function musclesAt(mesh: BodyMesh, x: number, y: number, width: number, height: number, view: BodyView): Hit[] {
  if (width <= 0 || height <= 0) return [];
  const ray = rayAt(x, y, width, height, view);
  const o = Float64Array.from(ray.from, (n) => n * UNIT);
  const d = Float64Array.from(ray.to, (n) => n * UNIT);
  const inv = Float64Array.from(d, (n) => 1 / n);
  const { positions: p, triangles: tri, boxes } = mesh;
  const [dx, dy, dz] = [d[0]!, d[1]!, d[2]!];
  const hits: { muscle: number; t: number }[] = [];
  mesh.muscles.forEach((m, muscle) => {
    if (!crosses(m.box, 0, o, inv)) return;
    let best = Infinity;
    for (let c = 0; c * PICK_TRIANGLES < m.count; c++) {
      if (!crosses(boxes, (m.boxAt + c) * 6, o, inv)) continue;
      const end = m.first + Math.min(m.count, (c + 1) * PICK_TRIANGLES);
      for (let t = m.first + c * PICK_TRIANGLES; t < end; t++) {
        // Möller and Trumbore's ray and triangle, either side of it.
        const a = tri[t * 3]! * 6;
        const b = tri[t * 3 + 1]! * 6;
        const e = tri[t * 3 + 2]! * 6;
        const [ax, ay, az] = [p[a]!, p[a + 1]!, p[a + 2]!];
        const [e1x, e1y, e1z] = [p[b]! - ax, p[b + 1]! - ay, p[b + 2]! - az];
        const [e2x, e2y, e2z] = [p[e]! - ax, p[e + 1]! - ay, p[e + 2]! - az];
        const hx = dy * e2z - dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (det === 0) continue;
        const [sx, sy, sz] = [o[0]! - ax, o[1]! - ay, o[2]! - az];
        const u = (sx * hx + sy * hy + sz * hz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const far = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (far >= 0 && far < best) best = far;
      }
    }
    if (best < Infinity) hits.push({ muscle, t: best });
  });
  return hits.sort((a, b) => a.t - b.t).map(({ muscle, t }) => ({ muscle, at: [ray.from[0] + ray.to[0] * t, ray.from[1] + ray.to[1] * t, ray.from[2] + ray.to[2] * t] }));
}

/**
 * The same for a fingertip, which is wider than a line: straight under it, or, when that misses the
 * body, the nearest of eight points around it (`reach`, px), so a wrist isn't a game of darts.
 */
export function musclesUnderFinger(mesh: BodyMesh, x: number, y: number, width: number, height: number, view: BodyView, reach: number): Hit[] {
  const straight = musclesAt(mesh, x, y, width, height, view);
  if (straight.length) return straight;
  for (const r of [reach / 2, reach]) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const near = musclesAt(mesh, x + Math.cos(a) * r, y + Math.sin(a) * r, width, height, view);
      if (near.length) return near;
    }
  }
  return [];
}
