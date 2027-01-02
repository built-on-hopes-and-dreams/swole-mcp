/// <reference types="node" />
// The 3D body off the phone (ADR 0067): the real file, real taps through it, what taps choose, one body on
// the graphics chip at a time, and what happens when a start goes wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MUSCLE_SLUGS, MUSCLE_TOP_LEVEL_GROUP_IDS, isMuscleSlug, topLevelGroupIdOf } from '@swole/shared';
import { readBody } from './bodyFile';
import { FRONT, closeUp, viewMatrix, turned, rayAt, type BodyView } from './camera';
import { sideOf } from './facing';
import { createFirstStart } from './firstStart';
import { bodyLooks, heatOf, trendHeat } from './looks';
import { musclesAt, musclesUnderFinger } from './pick';
import { createScene } from './scene';
import { tapped, type Chosen, type Selection } from './selection';
import { createStage } from './stage';

const bytes = new Uint8Array(readFileSync(join(import.meta.dirname, '../../../assets/body/body.bin')));
const mesh = readBody(bytes, isMuscleSlug);
const slug = (h: { muscle: number }) => mesh.muscles[h.muscle]!.slug;
const W = 380;
const H = 400;
const BACK: BodyView = { ...FRONT, yaw: Math.PI };

test('the file holds every muscle of the app once, and every index is inside it', () => {
  assert.deepEqual(mesh.muscles.map((m) => m.slug).sort(), [...MUSCLE_SLUGS].sort());
  assert.ok(mesh.triangles.every((i) => i < mesh.vertexCount));
  assert.equal(mesh.muscles.reduce((n, m) => n + m.count, 0), mesh.triangleCount);
  mesh.muscles.forEach((m, i) => {
    for (let t = m.first; t < m.first + m.count; t += 97) assert.equal(mesh.vertices[mesh.triangles[t * 3]! * 12 + 6], i, m.slug);
  });
  assert.ok(bytes.length < 1_800_000, 'the body stays small');
});

test('a file that is cut short, of another kind or with an unknown muscle is refused', () => {
  assert.throws(() => readBody(bytes.slice(0, 20), isMuscleSlug), /cut short/);
  assert.throws(() => readBody(bytes.slice(0, 900_000), isMuscleSlug), /cut short/);
  assert.throws(() => readBody(new Uint8Array(100), isMuscleSlug), /not a body file/);
  assert.throws(() => readBody(bytes, (s) => s !== 'soleus'), /unknown muscle soleus/);
  // Bytes that start off a 4-byte edge, as a slice of a larger read may.
  const off = new Uint8Array(bytes.length + 1);
  off.set(bytes, 1);
  assert.equal(readBody(off.subarray(1), isMuscleSlug).triangleCount, mesh.triangleCount);
});

test('a tap goes through what is drawn there: the point of the body on the line lands on the tapped pixel', () => {
  for (const view of [FRONT, BACK, { yaw: 0.7, zoom: 1.9, target: [0.1, 0.4, 0.05] }] as BodyView[]) {
    for (const [x, y] of [[190, 100], [150, 220], [230, 300]] as const) {
      const { from, to } = rayAt(x, y, W, H, view);
      const p = [0, 1, 2].map((k) => from[k]! + to[k]! * 6);
      const m = viewMatrix(view, W / H);
      const clip = [0, 1, 3].map((r) => m[r]! * p[0]! + m[4 + r]! * p[1]! + m[8 + r]! * p[2]! + m[12 + r]!);
      assert.ok(Math.abs(((clip[0]! / clip[2]! + 1) / 2) * W - x) < 0.01);
      assert.ok(Math.abs(((1 - clip[1]! / clip[2]!) / 2) * H - y) < 0.01);
    }
  }
  assert.deepEqual(turned([0, 0, 1], Math.PI / 2).map((n) => Math.round(n)), [1, 0, 0]);
});

test('close on a muscle the body still stands in the middle with both hands in the frame, whatever was tapped and however wide the card', () => {
  for (const width of [296, 340, 380]) {
    for (const y of [-1, -0.4, 0, 0.3, 0.95]) {
      const near = closeUp(y, width / H);
      assert.ok(near.zoom > 1.5, `closer than before: ${near.zoom}`);
      for (const yaw of [0, Math.PI]) {
        const m = viewMatrix({ yaw, ...near }, width / H);
        const at = (r: number, p: number[]) => m[r]! * p[0]! + m[4 + r]! * p[1]! + m[8 + r]! * p[2]! + m[12 + r]!;
        let [left, right, top, foot] = [1, -1, -1, 1];
        for (const { box } of mesh.muscles) {
          for (const k of [0, 3]) {
            const p = [box[k]! / 32767, box[k === 0 ? 1 : 4]! / 32767, 0];
            const [x, up] = [at(0, p) / at(3, p), at(1, p) / at(3, p)];
            [left, right, top, foot] = [Math.min(left, x), Math.max(right, x), Math.max(top, up), Math.min(foot, up)];
          }
        }
        assert.ok(left > -1 && right < 1, `${width} wide, ${y}: hands at ${left.toFixed(2)} and ${right.toFixed(2)}`);
        assert.ok(Math.abs(left + right) < 0.05, 'in the middle');
        assert.ok(foot < -0.85 && top > 0.85, `no empty half: ${foot.toFixed(2)} to ${top.toFixed(2)}`);
      }
    }
  }
});

test('from the front a tap on the chest meets the chest first, with what lies behind it after', () => {
  const hits = musclesAt(mesh, 168, 88, W, H, FRONT).map(slug);
  assert.equal(topLevelGroupIdOf(hits[0]!), 'chest');
  assert.ok(hits.length > 2);
  assert.equal(new Set(hits).size, hits.length, 'each muscle once');
  assert.equal(topLevelGroupIdOf(slug(musclesAt(mesh, 175, 130, W, H, BACK)[0]!)), 'lats');
  assert.deepEqual(musclesAt(mesh, 5, 5, W, H, FRONT), []);
  assert.deepEqual(musclesAt(mesh, 5, 5, 0, 0, FRONT), []);
});

test('the abs are the first thing a tap on the belly meets, not the sheets of the obliques over them', () => {
  for (const y of [135, 150, 165]) assert.equal(topLevelGroupIdOf(slug(musclesAt(mesh, 182, y, W, H, FRONT)[0]!)), 'abs', `${y}`);
  // Beside the abs the obliques are where they belong.
  assert.equal(topLevelGroupIdOf(slug(musclesAt(mesh, 160, 155, W, H, FRONT)[0]!)), 'obliques');
});

test('the hip flexors are met at the top of the thigh and the neck above the collarbones, though most of both lies deep', () => {
  assert.equal(topLevelGroupIdOf(slug(musclesAt(mesh, 172, 180, W, H, FRONT)[0]!)), 'hip-flexors');
  for (const [x, y] of [[184, 28], [196, 38]] as const) assert.equal(topLevelGroupIdOf(slug(musclesAt(mesh, x, y, W, H, FRONT)[0]!)), 'neck');
});

test('what is chosen by its name is shown from the side it is seen best from', () => {
  const count = (yaw: number) => {
    const first = new Map<string, number>();
    for (let x = 90; x < 290; x += 4) for (let y = 10; y < 390; y += 4) {
      const hit = musclesAt(mesh, x, y, W, H, { ...FRONT, yaw })[0];
      if (hit) for (const k of new Set([slug(hit), topLevelGroupIdOf(slug(hit))])) first.set(k, (first.get(k) ?? 0) + 1);
    }
    return first;
  };
  const [front, back] = [count(0.35), count(Math.PI + 0.35)];
  // Seen through others from the wrong side (lower back, back of the neck), or with a part on each (shoulders: presses and raises train the front and side).
  const judged = new Set(['lower-back', 'neck', 'shoulders']);
  const check = (k: string, c: Chosen) => {
    const [f, b] = [front.get(k) ?? 0, back.get(k) ?? 0];
    const [here, there] = sideOf(c) > Math.PI ? [b, f] : [f, b];
    // A sliver either way says nothing.
    assert.ok(Math.max(f, b) < 12 || here >= there * 0.5, `${k}: ${f} in front, ${b} behind`);
  };
  for (const g of MUSCLE_TOP_LEVEL_GROUP_IDS) if (!judged.has(g)) check(g, { kind: 'group', id: g });
  for (const m of MUSCLE_SLUGS) if (!judged.has(topLevelGroupIdOf(m)) || topLevelGroupIdOf(m) === 'shoulders') check(m, { kind: 'muscle', slug: m });
});

test('a fingertip that lands just beside an arm still takes it; one well beside the body takes nothing', () => {
  let x = 0;
  while (!musclesAt(mesh, x, 200, W, H, FRONT).length) x++;
  assert.ok(musclesUnderFinger(mesh, x - 6, 200, W, H, FRONT, 14).length > 0);
  assert.deepEqual(musclesUnderFinger(mesh, x - 40, 200, W, H, FRONT, 14), []);
});

const at = (...through: string[]) => ({ through, spot: [0, 0, 0] as const });
const far = (...through: string[]) => ({ through, spot: [0.5, 0, 0] as const });
const said = (s: Selection | null) => (s ? (s.chosen.kind === 'group' ? `all ${s.chosen.id}` : s.chosen.slug) : null);

test('taps: the group, then the muscle, then each one behind it, then the first again', () => {
  const pile = at('mid-chest', 'pec-minor', 'serratus-anterior', 'subscapularis');
  let s: Selection | null = null;
  const seen: (string | null)[] = [];
  for (let i = 0; i < 6; i++) seen.push(said((s = tapped(s, pile, 0.1))));
  // Through to a shoulder muscle and round again, never back to the group half way.
  assert.deepEqual(seen, ['all chest', 'mid-chest', 'pec-minor', 'serratus-anterior', 'subscapularis', 'mid-chest']);
});

test('taps: a group of one muscle is that muscle, so the second tap already goes through it', () => {
  const back = at('latissimus-dorsi', 'longissimus-thoracis');
  const first = tapped(null, back, 0.1);
  assert.equal(said(first), 'latissimus-dorsi');
  assert.equal(said(tapped(first, back, 0.1)), 'longissimus-thoracis');
});

test('taps: a wobble is the same place; elsewhere in the group is that muscle; another group starts there; beside clears', () => {
  const on = tapped(tapped(null, at('mid-chest', 'pec-minor'), 0.1), at('mid-chest', 'pec-minor'), 0.1);
  assert.equal(said(tapped(on, { through: ['upper-chest'], spot: [0.05, 0, 0] }, 0.1)), 'pec-minor');
  assert.equal(said(tapped(on, far('upper-chest', 'subclavius'), 0.1)), 'upper-chest');
  assert.equal(said(tapped(on, far('front-delt'), 0.1)), 'all shoulders');
  assert.equal(tapped(on, null, 0.1), null);
  assert.equal(tapped(on, at(), 0.1), null);
});

test('colours: rest is grey, more work is stronger, a choice is lit and the rest is seen through', () => {
  assert.equal(heatOf(0, 10), 0);
  assert.equal(heatOf(3, 0), 0);
  assert.ok(heatOf(0.01, 10) > 0.2 && heatOf(5, 10) > heatOf(2, 10) && heatOf(10, 10) === 1);
  // Each half by its own work: only the left chest was trained here.
  assert.deepEqual([...bodyLooks(['soleus', 'mid-chest'], new Map([['mid-chest', { left: 4, right: 0 }]]), null)], [0, 0, 1, 0, 1, 0, 1, 0]);
  const picked = bodyLooks(['soleus', 'mid-chest'], new Map(), { kind: 'group', id: 'calves' });
  assert.deepEqual([...picked.subarray(0, 4)], [0, 0, 1, 1]);
  assert.ok(picked[6]! < 0.5 && picked[7] === 0);
});

test('a trend is a place from red to green, apart from grey', () => {
  assert.deepEqual([null, 0, 0.5, 1].map(trendHeat), [0, 1, 1.5, 2]);
  assert.deepEqual([...bodyLooks(['soleus', 'mid-chest'], new Map([['mid-chest', { left: 1.25, right: 2 }]]), null, 'trend')], [0, 0, 1, 0, 1.25, 2, 1, 0]);
  assert.deepEqual([...bodyLooks(['mid-chest'], new Map([['mid-chest', { left: 2, right: 2 }]]), { kind: 'group', id: 'chest' }, 'trend')], [2, 2, 1, 0], 'chosen, it keeps its colour');
});

test('a muscle that gets a trend, or loses it, never passes through the colours between', () => {
  const seen: number[] = [];
  const b = scene({ looks: (l) => seen.push(l[0]!) });
  b.run();
  b.s.paint(Float32Array.of(2, 2, 1, 0));
  b.run();
  b.s.paint(Float32Array.of(0, 0, 1, 0));
  b.run();
  assert.deepEqual([...new Set(seen)], [0, 2]);
  b.s.paint(Float32Array.of(1.2, 1.2, 1, 0));
  b.run();
  b.s.paint(Float32Array.of(1.8, 1.8, 1, 0));
  assert.ok(b.run() > 3, 'between two trends it glides');
});

function scene(o: { still?: boolean; draw?: () => void; looks?: (l: Float32Array) => void } = {}) {
  let next: ((now: number) => void) | null = null;
  let frames = 0;
  const failures: unknown[] = [];
  let shown: BodyView = FRONT;
  const s = createScene(
    {
      mesh,
      renderer: { draw: (v, l) => ((shown = { ...v }), o.looks?.(l), o.draw?.()) },
      present: () => frames++,
      frame: (fn) => {
        next = fn;
        return () => (next = null);
      },
      onFail: (e) => failures.push(e),
      still: o.still ?? false,
    },
    { ...FRONT, looks: new Float32Array(4) },
  );
  let now = 0;
  const run = (max = 600) => {
    let n = 0;
    while (next && n < max) {
      const f = next as (now: number) => void;
      next = null;
      f((now += 16));
      n++;
    }
    return n;
  };
  return { s, run, frames: () => frames, failures, shown: () => shown };
}

test('a body at rest draws nothing: frames come only while something moves', () => {
  const b = scene();
  assert.equal(b.run(), 1);
  assert.equal(b.run(), 0);
  b.s.turn(0.3);
  assert.equal(b.run(), 1);
  b.s.look({ zoom: 1.9, target: [0, 0.4, 0] });
  const n = b.run();
  assert.ok(n > 3 && n < 60, `${n} frames to glide in`);
  assert.equal(b.shown().zoom, 1.9);
  b.s.fling(6);
  assert.ok(b.run() < 200, 'a flick runs out');
  b.s.flip();
  b.run();
  assert.ok(Math.abs(Math.cos(b.shown().yaw)) > 0.999);
});

test('a muscle chosen by name turns the body to it, the shorter way', () => {
  const b = scene();
  b.run();
  b.s.face(Math.PI + 0.35);
  b.run();
  assert.ok(Math.abs(Math.sin((b.shown().yaw - Math.PI - 0.35) / 2)) < 0.01 && Math.abs(b.shown().yaw) < Math.PI + 0.01, `${b.shown().yaw}`);
});

test('with reduced motion every change is there in one frame', () => {
  const b = scene({ still: true });
  b.run();
  b.s.look({ zoom: 1.9, target: [0, 0.4, 0] });
  assert.equal(b.run(), 1);
  assert.equal(b.shown().zoom, 1.9);
  b.s.fling(6);
  assert.equal(b.run(), 0);
});

test('a drawing that fails ends the body once and is never asked again', () => {
  let broken = false;
  const b = scene({
    draw: () => {
      if (broken) throw new Error('lost');
    },
  });
  b.run();
  broken = true;
  b.s.turn(1);
  b.run();
  b.s.turn(1);
  b.s.fling(3);
  assert.equal(b.run(), 0);
  assert.equal(b.failures.length, 1);
});

test('one body at a time: the newest has the stage, and it goes back when that one leaves', () => {
  const stage = createStage();
  const [home, exercise] = [Symbol('home'), Symbol('exercise')];
  let told = 0;
  stage.subscribe(() => told++);
  stage.enter(home);
  stage.enter(exercise);
  assert.equal(stage.on(), exercise);
  stage.leave(exercise);
  assert.equal(stage.on(), home);
  stage.leave(home);
  stage.leave(home);
  assert.equal(stage.on(), null);
  assert.equal(told, 4);
});

test('an app that ended during a 3D start waits for a tap next time; a good start leaves nothing behind', () => {
  const kept = new Map<string, string>();
  const store = { getItemSync: (k: string) => kept.get(k) ?? null, setItemSync: (k: string, v: string) => void kept.set(k, v), removeItemSync: (k: string) => void kept.delete(k) };
  const first = createFirstStart(store);
  assert.equal(first.held(), false);
  first.starting();
  // The app ends here. The next launch:
  const second = createFirstStart(store);
  assert.equal(second.held(), true);
  second.allow();
  assert.equal(second.held(), false);
  second.starting();
  second.fine(true);
  second.starting();
  assert.equal(kept.size, 0, 'one good start is enough for a launch');
  assert.equal(createFirstStart(store).held(), false);
  const closedEarly = createFirstStart(store);
  closedEarly.starting();
  closedEarly.fine(false);
  assert.equal(kept.size, 0);
});
