/**
 * Makes the app's 3D body, apps/mobile/assets/body/body.bin, from the exported muscles
 * (scripts/z-anatomy, `muscles-pick.bin` and `muscles-added.bin`): `npm run body:build`. `--check` fails when the file in git
 * isn't what this makes. The layout is described once, in apps/mobile/src/features/muscles/bodyFile.ts.
 *
 * The export has 200,000 triangles, twice what a phone's screen can show of it. Each muscle is
 * simplified on its own (so every muscle keeps its own closed shape and its own taps), its normals are
 * taken from the full export, and how open each point is to the light around it is worked out here once
 * instead of on the phone.
 *
 * One change to the shape: the flat front sheets of the obliques, which are tendon, are cut away where
 * they cover the abs. Whole, they hide the abs completely, so trained abs would never show and a tap on
 * them would choose the obliques.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { BODY_MAGIC, BODY_VERSION, PICK_TRIANGLES, VERTEX_BYTES } from '../../apps/mobile/src/features/muscles/bodyFile.ts';

const DIR = join(import.meta.dirname, '../../apps/mobile/assets/body');
const OUT = join(DIR, 'body.bin');
/** Share of each muscle's triangles kept, and how far (as a share of its size) its surface may move. */
const KEEP = 0.42;
const MAX_ERROR = 0.01;
const KEEP_ADDED = 0.16;
/** A muscle this small keeps every triangle. */
const SMALL = 400;
/** Directions light is tried from, and the size of each one's depth picture. */
const LIGHTS = 128;
const DEPTH = 640;

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

function readExport(file) {
  const b = readFileSync(join(DIR, file));
  if (b.toString('latin1', 0, 4) !== 'MPCK' || b.readUInt16LE(4) !== 1) throw new Error(file + ' is not the export this reads');
  let o = 8;
  const out = [];
  for (let n = b.readUInt16LE(6); n > 0; n--) {
    const len = b[o++];
    const slug = b.toString('latin1', o, (o += len));
    const lo = [0, 1, 2].map((k) => b.readFloatLE(o + k * 4));
    const hi = [3, 4, 5].map((k) => b.readFloatLE(o + k * 4));
    o += 24;
    const pos = new Float32Array(b.readUInt32LE(o) * 3);
    o += 4;
    for (let i = 0; i < pos.length; i++, o += 2) pos[i] = lo[i % 3] + (b.readUInt16LE(o) / 65535) * (hi[i % 3] - lo[i % 3]);
    const idx = new Uint32Array(b.readUInt32LE(o) * 3);
    o += 4;
    for (let i = 0; i < idx.length; i++, o += 2) idx[i] = b.readUInt16LE(o);
    out.push({ slug, pos, idx });
  }
  return out;
}

/** Smooth normals of the full mesh, corners at the same place counted as one. */
function normals({ pos, idx }) {
  const same = new Map();
  const at = new Uint32Array(pos.length / 3);
  for (let v = 0; v < at.length; v++) {
    const key = `${pos[v * 3]},${pos[v * 3 + 1]},${pos[v * 3 + 2]}`;
    if (!same.has(key)) same.set(key, v);
    at[v] = same.get(key);
  }
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    const u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]);
    const v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const p of [idx[i], idx[i + 1], idx[i + 2]]) for (let k = 0; k < 3; k++) n[at[p] * 3 + k] += f[k];
  }
  for (let v = 0; v < at.length; v++) {
    const s = at[v] * 3;
    if (s !== v * 3) n.copyWithin(v * 3, s, s + 3);
  }
  for (let v = 0; v < n.length; v += 3) {
    const l = Math.hypot(n[v], n[v + 1], n[v + 2]) || 1;
    for (let k = 0; k < 3; k++) n[v + k] /= l;
  }
  return n;
}

/** The abs as seen from the front: how far forward they are at each place, −∞ where there are none. */
function absFront(all) {
  const STEP = 0.0015;
  const at = new Map();
  for (const m of all) {
    if (!['rectus-abdominis', 'pyramidalis'].includes(m.slug)) continue;
    for (let i = 0; i < m.idx.length; i += 3) {
      const [a, b, c] = [m.idx[i] * 3, m.idx[i + 1] * 3, m.idx[i + 2] * 3];
      const p = m.pos;
      // Triangles are smaller than a few steps: their corners, edges and middle cover them.
      const size = Math.max(Math.abs(p[a] - p[b]), Math.abs(p[a] - p[c]), Math.abs(p[a + 1] - p[b + 1]), Math.abs(p[a + 1] - p[c + 1]), Math.abs(p[b] - p[c]), Math.abs(p[b + 1] - p[c + 1]));
      const n = Math.max(1, Math.ceil(size / STEP));
      for (let u = 0; u <= n; u++)
        for (let v = 0; u + v <= n; v++) {
          const [x, y, z] = [0, 1, 2].map((k) => p[a + k] + ((p[b + k] - p[a + k]) * u + (p[c + k] - p[a + k]) * v) / n);
          const key = `${Math.round(x / STEP)},${Math.round(y / STEP)}`;
          at.set(key, Math.max(at.get(key) ?? -Infinity, z));
        }
    }
  }
  return (x, y) => {
    let z = -Infinity;
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) z = Math.max(z, at.get(`${Math.round(x / STEP) + dx},${Math.round(y / STEP) + dy}`) ?? -Infinity);
    return z;
  };
}

/** The sheets wrap the abs, front and back, within this depth (metres); the back of the body is far behind it. */
const ABS_WRAP = 0.05;

function uncoverAbs(all) {
  const front = absFront(all);
  for (const m of all) {
    if (!['external-oblique', 'internal-oblique', 'transversus-abdominis'].includes(m.slug)) continue;
    const kept = [];
    for (let i = 0; i < m.idx.length; i += 3) {
      const t = [m.idx[i], m.idx[i + 1], m.idx[i + 2]];
      const [x, y, z] = [0, 1, 2].map((k) => (m.pos[t[0] * 3 + k] + m.pos[t[1] * 3 + k] + m.pos[t[2] * 3 + k]) / 3);
      const abs = front(x, y);
      if (abs === -Infinity || z < abs - ABS_WRAP) kept.push(...t);
    }
    m.idx = Uint32Array.from(kept);
  }
  return all;
}

// The first export, and the muscles cut out of the same Z-Anatomy file later (ADR 0120), which are finer and lie deep: they keep less.
const muscles = [...readExport('muscles-pick.bin').map((m) => ({ ...m, keep: KEEP })), ...readExport('muscles-added.bin').map((m) => ({ ...m, keep: KEEP_ADDED }))].map((m) => ({ ...m, n: normals(m) }));
uncoverAbs(muscles);
const parts = muscles.splice(0).map(({ n, ...m }) => {
  const want = Math.floor((m.idx.length / 3) * m.keep) * 3;
  const idx = m.idx.length / 3 <= SMALL ? Uint32Array.from(m.idx) : Uint32Array.from(MeshoptSimplifier.simplify(m.idx, m.pos, 3, want, MAX_ERROR)[0]);
  // Renumbers `idx` in place, near triangles next to near ones (tight boxes for taps, a warm vertex cache).
  const [remap, used] = MeshoptEncoder.reorderMesh(idx, true, false);
  const pos = new Float32Array(used * 3);
  const nor = new Float32Array(used * 3);
  for (let v = 0; v < remap.length; v++) {
    if (remap[v] === 0xffffffff) continue;
    pos.set(m.pos.subarray(v * 3, v * 3 + 3), remap[v] * 3);
    nor.set(n.subarray(v * 3, v * 3 + 3), remap[v] * 3);
  }
  return { slug: m.slug, pos, nor, idx };
});
muscles.push(...parts);

const vertexCount = muscles.reduce((s, m) => s + m.pos.length / 3, 0);
const triangleCount = muscles.reduce((s, m) => s + m.idx.length / 3, 0);
const pos = new Float32Array(vertexCount * 3);
const nor = new Float32Array(vertexCount * 3);
const own = new Uint8Array(vertexCount);
const idx = new Uint32Array(triangleCount * 3);
{
  let v = 0;
  let t = 0;
  muscles.forEach((m, i) => {
    m.first = t / 3;
    pos.set(m.pos, v * 3);
    nor.set(m.nor, v * 3);
    own.fill(i, v, v + m.pos.length / 3);
    for (const k of m.idx) idx[t++] = k + v;
    v += m.pos.length / 3;
  });
}

const lo = [Infinity, Infinity, Infinity];
const hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i++) {
  lo[i % 3] = Math.min(lo[i % 3], pos[i]);
  hi[i % 3] = Math.max(hi[i % 3], pos[i]);
}
const centre = lo.map((l, k) => (l + hi[k]) / 2);
const half = Math.max(...hi.map((h, k) => (h - lo[k]) / 2));

/** How much of the light around each point reaches it, 0–1: seen or hidden from LIGHTS directions. */
function openness() {
  const seen = new Float32Array(vertexCount);
  const all = new Float32Array(vertexCount);
  const scale = DEPTH / 2 / (half * 1.05);
  const near = half * 0.004;
  const p = new Float32Array(vertexCount * 3);
  for (let l = 0; l < LIGHTS; l++) {
    // Even over the sphere (golden spiral).
    const y = 1 - (2 * (l + 0.5)) / LIGHTS;
    const r = Math.sqrt(1 - y * y);
    const a = l * Math.PI * (3 - Math.sqrt(5));
    const d = [Math.cos(a) * r, y, Math.sin(a) * r];
    const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]];
    const ul = Math.hypot(...u);
    u = u.map((x) => x / ul);
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let v = 0; v < vertexCount; v++) {
      const q = [0, 1, 2].map((k) => pos[v * 3 + k] - centre[k]);
      p[v * 3] = (q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) * scale + DEPTH / 2;
      p[v * 3 + 1] = (q[0] * w[0] + q[1] * w[1] + q[2] * w[2]) * scale + DEPTH / 2;
      p[v * 3 + 2] = q[0] * d[0] + q[1] * d[1] + q[2] * d[2];
    }
    const depth = new Float32Array(DEPTH * DEPTH).fill(-Infinity);
    for (let i = 0; i < idx.length; i += 3) {
      const [A, B, C] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      const area = (p[B] - p[A]) * (p[C + 1] - p[A + 1]) - (p[C] - p[A]) * (p[B + 1] - p[A + 1]);
      if (area === 0) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(p[A], p[B], p[C]) - 0.5));
      const x1 = Math.min(DEPTH - 1, Math.floor(Math.max(p[A], p[B], p[C]) - 0.5));
      const y0 = Math.max(0, Math.ceil(Math.min(p[A + 1], p[B + 1], p[C + 1]) - 0.5));
      const y1 = Math.min(DEPTH - 1, Math.floor(Math.max(p[A + 1], p[B + 1], p[C + 1]) - 0.5));
      for (let yy = y0; yy <= y1; yy++)
        for (let xx = x0; xx <= x1; xx++) {
          const [sx, sy] = [xx + 0.5, yy + 0.5];
          const b = ((sx - p[A]) * (p[C + 1] - p[A + 1]) - (p[C] - p[A]) * (sy - p[A + 1])) / area;
          const c = ((p[B] - p[A]) * (sy - p[A + 1]) - (sx - p[A]) * (p[B + 1] - p[A + 1])) / area;
          if (b < 0 || c < 0 || b + c > 1) continue;
          const z = p[A + 2] + b * (p[B + 2] - p[A + 2]) + c * (p[C + 2] - p[A + 2]);
          if (z > depth[yy * DEPTH + xx]) depth[yy * DEPTH + xx] = z;
        }
    }
    for (let v = 0; v < vertexCount; v++) {
      const face = nor[v * 3] * d[0] + nor[v * 3 + 1] * d[1] + nor[v * 3 + 2] * d[2];
      if (face <= 0) continue;
      const xx = Math.min(DEPTH - 1, Math.max(0, Math.floor(p[v * 3])));
      const yy = Math.min(DEPTH - 1, Math.max(0, Math.floor(p[v * 3 + 1])));
      all[v] += face;
      if (p[v * 3 + 2] >= depth[yy * DEPTH + xx] - near - (half * 0.006) / Math.max(face, 0.2)) seen[v] += face;
    }
  }
  return seen.map((s, v) => (all[v] > 0 ? s / all[v] : 1));
}

const open = openness();
const boxCount = muscles.reduce((s, m) => s + Math.ceil(m.idx.length / 3 / PICK_TRIANGLES), 0);
const names = Buffer.from(muscles.map((m) => m.slug).join('\n'), 'latin1');
const out = Buffer.alloc(36 + muscles.length * 20 + vertexCount * VERTEX_BYTES + triangleCount * 12 + boxCount * 12 + names.length);
let o = 0;
for (const n of [BODY_MAGIC, BODY_VERSION, muscles.length, vertexCount, triangleCount]) o = out.writeUInt32LE(n, o);
for (const n of [...centre, half]) o = out.writeFloatLE(n, o);
const q = new Int16Array(pos.length);
for (let i = 0; i < pos.length; i++) q[i] = Math.round(((pos[i] - centre[i % 3]) / half) * 32767);
const boxOf = (first, count) => {
  const b = [32767, 32767, 32767, -32768, -32768, -32768];
  for (let i = first * 3; i < (first + count) * 3; i++)
    for (let k = 0; k < 3; k++) {
      const x = q[idx[i] * 3 + k];
      b[k] = Math.min(b[k], x);
      b[k + 3] = Math.max(b[k + 3], x);
    }
  return b;
};
for (const m of muscles) {
  const count = m.idx.length / 3;
  o = out.writeUInt32LE(m.first, o);
  o = out.writeUInt32LE(count, o);
  for (const x of boxOf(m.first, count)) o = out.writeInt16LE(x, o);
}
for (let v = 0; v < vertexCount; v++) {
  for (let k = 0; k < 3; k++) o = out.writeInt16LE(q[v * 3 + k], o);
  o = out.writeUInt8(own[v], o);
  o = out.writeUInt8(Math.round(open[v] * 255), o);
  for (let k = 0; k < 3; k++) o = out.writeInt8(Math.round(nor[v * 3 + k] * 127), o);
  o = out.writeUInt8(0, o);
}
for (const i of idx) o = out.writeUInt32LE(i, o);
for (const m of muscles) {
  const count = m.idx.length / 3;
  for (let i = 0; i < count; i += PICK_TRIANGLES) for (const x of boxOf(m.first + i, Math.min(PICK_TRIANGLES, count - i))) o = out.writeInt16LE(x, o);
}
names.copy(out, o);

if (process.argv.includes('--check')) {
  if (!readFileSync(OUT).equals(out)) throw new Error('assets/body/body.bin is not what scripts/body/build.mjs makes: run npm run body:build');
  console.log('body.bin is up to date');
} else {
  writeFileSync(OUT, out);
  console.log(`body.bin: ${muscles.length} muscles, ${vertexCount} vertices, ${triangleCount} triangles, ${(out.length / 1024).toFixed(0)} KB`);
}
