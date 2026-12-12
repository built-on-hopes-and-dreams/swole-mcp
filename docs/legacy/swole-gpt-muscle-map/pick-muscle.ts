import {
  MUSCLE_SLUGS,
  leavesOfGroup,
  topLevelGroupIdOf,
  type MuscleGroupId,
  type MuscleSlug,
} from "@swole-gpt/domain/muscles";
import type { MusclePickAtlas, Vec3 } from "./muscle-pick-mesh";

/** Filament `FCamera::SENSOR_SIZE` — 24mm height of a 35mm frame. */
const SENSOR_SIZE = 0.024;
/** `Camera` in react-native-filament defaults `near` to 0.1 when omitted. */
const CAMERA_NEAR = 0.1;

/** Consecutive triangles per pick chunk; each chunk carries its own AABB. */
export const PICK_CHUNK_TRIANGLES = 32;

/** Chunk AABBs for `MusclePickMesh.chunkBounds`, built once at atlas parse. */
export function pickChunkBounds(
  positions: Float32Array,
  indices: Uint16Array,
): Float32Array {
  const triangles = indices.length / 3;
  const chunks = Math.ceil(triangles / PICK_CHUNK_TRIANGLES);
  const bounds = new Float32Array(chunks * 6);
  for (let chunk = 0; chunk < chunks; chunk += 1) {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    const first = chunk * PICK_CHUNK_TRIANGLES * 3;
    const end = Math.min(indices.length, first + PICK_CHUNK_TRIANGLES * 3);
    for (let i = first; i < end; i += 1) {
      const p = indices[i]! * 3;
      const x = positions[p]!;
      const y = positions[p + 1]!;
      const z = positions[p + 2]!;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    const o = chunk * 6;
    bounds[o] = minX;
    bounds[o + 1] = minY;
    bounds[o + 2] = minZ;
    bounds[o + 3] = maxX;
    bounds[o + 4] = maxY;
    bounds[o + 5] = maxZ;
  }
  return bounds;
}

export type MusclePickCamera = {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  focalLengthMm: number;
};

type Ray = {
  origin: Vec3;
  direction: Vec3;
};

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function length(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function normalize(v: Vec3): Vec3 {
  const len = length(v);
  if (len === 0) {
    return [0, 0, 0];
  }
  return scale(v, 1 / len);
}

/**
 * Filament `mat3::lookTo`: columns are right, up, -lookDirection.
 * Degenerate-up swap matches `TMat33::lookTo` in filament `mat3.h`.
 */
function lookTo(direction: Vec3, up: Vec3): { x: Vec3; y: Vec3; z: Vec3 } {
  let normUp = up;
  if (Math.abs(dot(direction, normUp)) > 0.999) {
    normUp = [normUp[2], normUp[0], normUp[1]];
  }
  const x = normalize(cross(direction, normUp));
  const y = cross(x, direction);
  return { x, y, z: scale(direction, -1) };
}

/**
 * Inverse of react-native-filament `TransformManagerImpl::transformToUnitCube`
 * followed by `setEntityRotation(yaw, [0,1,0], multiplyCurrent=true)`.
 *
 * Unit-cube: `scale(2/maxExtent) * translate(-center)` with `maxExtent = 2 * max(halfExtent)`.
 * Yaw: Filament Y-axis rotation `x' = c x + s z`, `z' = -s x + c z`.
 */
export function worldRayToModelLocal(
  origin: Vec3,
  direction: Vec3,
  yaw: number,
  center: Vec3,
  halfExtent: Vec3,
): Ray {
  const maxExtent =
    2 * Math.max(halfExtent[0], halfExtent[1], halfExtent[2]);
  const scaleFactor = 2 / maxExtent;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const invRotate = (v: Vec3): Vec3 => [
    c * v[0] - s * v[2],
    v[1],
    s * v[0] + c * v[2],
  ];
  const o = invRotate(origin);
  const d = invRotate(direction);
  return {
    origin: [
      o[0] / scaleFactor + center[0],
      o[1] / scaleFactor + center[1],
      o[2] / scaleFactor + center[2],
    ],
    direction: [
      d[0] / scaleFactor,
      d[1] / scaleFactor,
      d[2] / scaleFactor,
    ],
  };
}

/**
 * Unproject a top-left display point through Filament `setLensProjection`.
 *
 * `h = 0.5 * near * (SENSOR_SIZE * 1000 / focalLengthMm)`, `w = h * aspect`
 * (`FCamera::projection` in filament `Camera.cpp`). NDC matches
 * react-native-filament `ViewWrapper::projectWorldToScreen`.
 */
export function displayPointToWorldRay(
  x: number,
  y: number,
  width: number,
  height: number,
  camera: MusclePickCamera,
): Ray | null {
  if (width <= 0 || height <= 0) {
    return null;
  }
  const aspect = width / height;
  const h = (0.5 * CAMERA_NEAR) * ((SENSOR_SIZE * 1000) / camera.focalLengthMm);
  const w = h * aspect;
  const ndcX = (2 * x) / width - 1;
  const ndcY = 1 - (2 * y) / height;
  const look = normalize(sub(camera.target, camera.position));
  const basis = lookTo(look, camera.up);
  const nearPoint = add(
    camera.position,
    add(
      add(scale(basis.x, ndcX * w), scale(basis.y, ndcY * h)),
      scale(look, CAMERA_NEAR),
    ),
  );
  return {
    origin: camera.position,
    direction: normalize(sub(nearPoint, camera.position)),
  };
}

function slab(
  origin: number,
  direction: number,
  min: number,
  max: number,
): [number, number] | null {
  if (direction === 0) {
    if (origin < min || origin > max) {
      return null;
    }
    return [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
  }
  const inv = 1 / direction;
  if (inv >= 0) {
    return [(min - origin) * inv, (max - origin) * inv];
  }
  return [(max - origin) * inv, (min - origin) * inv];
}

/** three.js `Ray.intersectsBox` / Kay–Kajiya slabs, with a parallel-axis guard. */
function rayHitsAabb(ray: Ray, min: Vec3, max: Vec3): boolean {
  const x = slab(ray.origin[0], ray.direction[0], min[0], max[0]);
  const y = slab(ray.origin[1], ray.direction[1], min[1], max[1]);
  const z = slab(ray.origin[2], ray.direction[2], min[2], max[2]);
  if (x == null || y == null || z == null) {
    return false;
  }
  const tmin = Math.max(x[0], y[0], z[0]);
  const tmax = Math.min(x[1], y[1], z[1]);
  return tmax >= 0 && tmin <= tmax;
}

/**
 * Watertight ray/triangle from three.js `Ray.intersectTriangle`
 * (Woop, Benthin, Wald, JCGT 2013). Returns ray `t` or null.
 */
function rayTriangleT(
  origin: Vec3,
  direction: Vec3,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): number | null {
  const dx = direction[0];
  const dy = direction[1];
  const dz = direction[2];
  const aox = ax - origin[0];
  const aoy = ay - origin[1];
  const aoz = az - origin[2];
  const box = bx - origin[0];
  const boy = by - origin[1];
  const boz = bz - origin[2];
  const cox = cx - origin[0];
  const coy = cy - origin[1];
  const coz = cz - origin[2];
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const adz = Math.abs(dz);
  let dkx: number;
  let dky: number;
  let dkz: number;
  let akx: number;
  let aky: number;
  let akz: number;
  let bkx: number;
  let bky: number;
  let bkz: number;
  let ckx: number;
  let cky: number;
  let ckz: number;
  if (adx >= ady && adx >= adz) {
    dkz = dx;
    akz = aox;
    bkz = box;
    ckz = cox;
    if (dx >= 0) {
      dkx = dy;
      dky = dz;
      akx = aoy;
      aky = aoz;
      bkx = boy;
      bky = boz;
      ckx = coy;
      cky = coz;
    } else {
      dkx = dz;
      dky = dy;
      akx = aoz;
      aky = aoy;
      bkx = boz;
      bky = boy;
      ckx = coz;
      cky = coy;
    }
  } else if (ady >= adz) {
    dkz = dy;
    akz = aoy;
    bkz = boy;
    ckz = coy;
    if (dy >= 0) {
      dkx = dz;
      dky = dx;
      akx = aoz;
      aky = aox;
      bkx = boz;
      bky = box;
      ckx = coz;
      cky = cox;
    } else {
      dkx = dx;
      dky = dz;
      akx = aox;
      aky = aoz;
      bkx = box;
      bky = boz;
      ckx = cox;
      cky = coz;
    }
  } else {
    dkz = dz;
    akz = aoz;
    bkz = boz;
    ckz = coz;
    if (dz >= 0) {
      dkx = dx;
      dky = dy;
      akx = aox;
      aky = aoy;
      bkx = box;
      bky = boy;
      ckx = cox;
      cky = coy;
    } else {
      dkx = dy;
      dky = dx;
      akx = aoy;
      aky = aox;
      bkx = boy;
      bky = box;
      ckx = coy;
      cky = cox;
    }
  }
  if (dkz === 0) {
    return null;
  }
  const sx = dkx / dkz;
  const sy = dky / dkz;
  const sz = 1 / dkz;
  const sax = akx - sx * akz;
  const say = aky - sy * akz;
  const sbx = bkx - sx * bkz;
  const sby = bky - sy * bkz;
  const scx = ckx - sx * ckz;
  const scy = cky - sy * ckz;
  const u = scx * sby - scy * sbx;
  const v = sax * scy - say * scx;
  const w = sbx * say - sby * sax;
  if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) {
    return null;
  }
  const det = u + v + w;
  if (det === 0) {
    return null;
  }
  const tScaled = sz * (u * akz + v * bkz + w * ckz);
  if (det > 0 ? tScaled < 0 : tScaled > 0) {
    return null;
  }
  return tScaled / det;
}

/**
 * Slab test against one chunk AABB in `bounds`, allocation-free. `inv*` are
 * 1/direction (±Infinity on a parallel axis, which the slab math handles).
 */
function rayHitsChunk(
  ray: Ray,
  invX: number,
  invY: number,
  invZ: number,
  bounds: Float32Array,
  o: number,
): boolean {
  let t1 = (bounds[o]! - ray.origin[0]) * invX;
  let t2 = (bounds[o + 3]! - ray.origin[0]) * invX;
  let tmin = Math.min(t1, t2);
  let tmax = Math.max(t1, t2);
  t1 = (bounds[o + 1]! - ray.origin[1]) * invY;
  t2 = (bounds[o + 4]! - ray.origin[1]) * invY;
  tmin = Math.max(tmin, Math.min(t1, t2));
  tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (bounds[o + 2]! - ray.origin[2]) * invZ;
  t2 = (bounds[o + 5]! - ray.origin[2]) * invZ;
  tmin = Math.max(tmin, Math.min(t1, t2));
  tmax = Math.min(tmax, Math.max(t1, t2));
  // NaN (0 * Infinity on a face-aligned parallel ray) falls back to testing
  // the chunk's triangles rather than risking a missed hit.
  if (Number.isNaN(tmin) || Number.isNaN(tmax)) {
    return true;
  }
  return tmax >= 0 && tmin <= tmax;
}

function closestTriangleT(
  ray: Ray,
  positions: Float32Array,
  indices: Uint16Array,
  chunkBounds: Float32Array,
): number | null {
  const invX = 1 / ray.direction[0];
  const invY = 1 / ray.direction[1];
  const invZ = 1 / ray.direction[2];
  const chunkIndices = PICK_CHUNK_TRIANGLES * 3;
  let best: number | null = null;
  for (let chunk = 0; chunk * 6 < chunkBounds.length; chunk += 1) {
    if (!rayHitsChunk(ray, invX, invY, invZ, chunkBounds, chunk * 6)) {
      continue;
    }
    const first = chunk * chunkIndices;
    const end = Math.min(indices.length, first + chunkIndices);
    for (let i = first; i < end; i += 3) {
      const ia = indices[i]! * 3;
      const ib = indices[i + 1]! * 3;
      const ic = indices[i + 2]! * 3;
      const t = rayTriangleT(
        ray.origin,
        ray.direction,
        positions[ia]!,
        positions[ia + 1]!,
        positions[ia + 2]!,
        positions[ib]!,
        positions[ib + 1]!,
        positions[ib + 2]!,
        positions[ic]!,
        positions[ic + 1]!,
        positions[ic + 2]!,
      );
      if (t == null || t < 0) {
        continue;
      }
      if (best == null || t < best) {
        best = t;
      }
    }
  }
  return best;
}

export function slugsAlongDisplayPoint(
  atlas: MusclePickAtlas,
  x: number,
  y: number,
  width: number,
  height: number,
  camera: MusclePickCamera,
  yaw: number,
  boundingCenter: Vec3,
  boundingHalfExtent: Vec3,
): MuscleSlug[] {
  const worldRay = displayPointToWorldRay(x, y, width, height, camera);
  if (worldRay == null) {
    return [];
  }
  const localRay = worldRayToModelLocal(
    worldRay.origin,
    worldRay.direction,
    yaw,
    boundingCenter,
    boundingHalfExtent,
  );
  const hits: Array<{ slug: MuscleSlug; t: number; order: number }> = [];
  MUSCLE_SLUGS.forEach((slug, order) => {
    const mesh = atlas[slug];
    if (!rayHitsAabb(localRay, mesh.min, mesh.max)) {
      return;
    }
    const t = closestTriangleT(
      localRay,
      mesh.positions,
      mesh.indices,
      mesh.chunkBounds,
    );
    if (t != null) {
      hits.push({ slug, t, order });
    }
  });
  hits.sort((a, b) => a.t - b.t || a.order - b.order);
  return hits.map((hit) => hit.slug);
}

export type MuscleMapSelection =
  | { kind: "group"; id: MuscleGroupId }
  | { kind: "muscle"; slug: MuscleSlug };

export function slugsOfSelection(
  selection: MuscleMapSelection,
): ReadonlySet<MuscleSlug> {
  if (selection.kind === "muscle") {
    return new Set([selection.slug]);
  }
  return new Set(leavesOfGroup(selection.id));
}

/**
 * Drill behind only while this tap is still the same column: the front hit is
 * the stack's original front, or the currently selected muscle. A new front
 * (after yaw, or a different muscle) replaces the stack.
 *
 * Miss: `{ slug: null, stack: [] }` — clear the column (viewport background).
 * End of stack: wrap to `stack[0]` (same-spot cycle).
 */
export function advanceMuscleStack(
  hits: readonly MuscleSlug[],
  selected: MuscleSlug | null,
  stack: readonly MuscleSlug[],
): { slug: MuscleSlug | null; stack: readonly MuscleSlug[] } {
  const front = hits[0];
  if (front == null) {
    return { slug: null, stack: [] };
  }
  if (
    selected == null ||
    stack.length === 0 ||
    !stack.includes(selected) ||
    (front !== stack[0] && front !== selected)
  ) {
    return { slug: front, stack: hits };
  }
  const index = stack.indexOf(selected);
  return { slug: stack[(index + 1) % stack.length] ?? stack[0], stack };
}

/**
 * First tap on a region selects its top-level group. Further taps on that
 * group pick the leaf under the finger (then the existing depth stack).
 * A tap on another group starts at that group. Miss clears selection.
 */
export function advanceMuscleSelection(
  hits: readonly MuscleSlug[],
  selected: MuscleMapSelection | null,
  stack: readonly MuscleSlug[],
): { selection: MuscleMapSelection | null; stack: readonly MuscleSlug[] } {
  const front = hits[0];
  if (front == null) {
    return { selection: null, stack: [] };
  }
  const groupId = topLevelGroupIdOf(front);
  if (selected == null) {
    return { selection: { kind: "group", id: groupId }, stack: hits };
  }
  const selectedGroupId =
    selected.kind === "group"
      ? selected.id
      : topLevelGroupIdOf(selected.slug);
  if (selectedGroupId !== groupId) {
    return { selection: { kind: "group", id: groupId }, stack: hits };
  }
  if (selected.kind === "group") {
    return { selection: { kind: "muscle", slug: front }, stack: hits };
  }
  const next = advanceMuscleStack(hits, selected.slug, stack);
  if (next.slug == null) {
    return { selection: null, stack: [] };
  }
  return { selection: { kind: "muscle", slug: next.slug }, stack: next.stack };
}
