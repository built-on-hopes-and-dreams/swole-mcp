/**
 * One live body: what it shows, what it is easing towards, and the frames in between. It asks for a
 * frame only while something is still moving, so a body at rest draws nothing at all. Anything the
 * graphics side throws ends the scene through `onFail`, once, and never reaches the app.
 */
import { musclesUnderFinger, type Hit } from './pick';
import type { BodyMesh } from './bodyFile';
import type { BodyView } from './camera';
import type { BodyRenderer } from './renderer';

/** How quickly an easing closes on its goal, per second (about a quarter of a second to settle). */
const PACE = 14;
/** How quickly a flick runs out, per second. */
const DRAG = 3.2;
const FULL_TURN = Math.PI * 2;

export interface SceneParts {
  mesh: BodyMesh;
  renderer: BodyRenderer;
  /** Shows the frame just drawn. */
  present: () => void;
  /** Calls back before the next frame with its time (ms); returns cancel. */
  frame: (fn: (now: number) => void) => () => void;
  onFail: (e: unknown) => void;
  /** Nothing glides or spins on: every change is there at once (the phone's reduced motion setting). */
  still: boolean;
}

export type Scene = ReturnType<typeof createScene>;

export function createScene({ mesh, renderer, present, frame, onFail, still }: SceneParts, start: BodyView & { looks: Float32Array }) {
  const now: { yaw: number; zoom: number; target: [number, number, number] } = { yaw: start.yaw, zoom: start.zoom, target: [...start.target] };
  let goal = { yaw: start.yaw, zoom: start.zoom, target: [...start.target] };
  const looks = Float32Array.from(start.looks);
  let looksGoal = start.looks;
  let spin = 0;
  let last = 0;
  let cancel: (() => void) | null = null;
  let over = false;

  const end = () => {
    over = true;
    cancel?.();
    cancel = null;
  };

  /** Moves everything one step on; false once nothing is left to move. */
  const step = (dt: number): boolean => {
    let moving = false;
    if (spin !== 0) {
      goal.yaw += spin * dt;
      now.yaw = goal.yaw;
      spin *= Math.exp(-DRAG * dt);
      if (Math.abs(spin) < 0.05) spin = 0;
      moving = spin !== 0;
    }
    const k = still ? 1 : 1 - Math.exp(-PACE * dt);
    const near = (a: number, b: number, least: number) => {
      if (Math.abs(b - a) <= least) return b;
      moving = true;
      return a + (b - a) * k;
    };
    now.yaw = near(now.yaw, goal.yaw, 0.002);
    now.zoom = near(now.zoom, goal.zoom, 0.002);
    for (let i = 0; i < 3; i++) now.target[i] = near(now.target[i]!, goal.target[i]!, 0.001);
    for (let i = 0; i < looks.length; i++) looks[i] = near(looks[i]!, looksGoal[i]!, 0.004);
    return moving && !still;
  };

  const draw = (at: number) => {
    cancel = null;
    if (over) return;
    try {
      // A long gap (the phone was busy, the first frame) counts as one frame, so nothing leaps.
      const moving = step(Math.min(last ? (at - last) / 1000 : 1 / 60, 1 / 30));
      last = moving ? at : 0;
      renderer.draw(now, looks);
      present();
      if (moving) ask();
    } catch (e) {
      end();
      onFail(e);
    }
  };
  const ask = () => {
    if (!over && !cancel) cancel = frame(draw);
  };
  ask();

  return {
    /** New colours and a new choice, eased into. */
    paint(next: Float32Array) {
      // Grey is no place on a trend's way (looks.ts): one that gets its colour or loses it changes at once, never through red.
      for (let i = 0; i < next.length; i++) if (i % 4 < 2 && (looks[i]! > 1 || next[i]! > 1) && (!looks[i] || !next[i])) looks[i] = next[i]!;
      looksGoal = next;
      ask();
    },
    /** Turns with the finger, by radians. */
    turn(by: number) {
      spin = 0;
      goal.yaw += by;
      now.yaw = goal.yaw;
      ask();
    },
    /** Lets go at a speed, radians per second. */
    fling(speed: number) {
      if (still) return;
      spin = Math.max(-9, Math.min(9, speed));
      ask();
    },
    /** To the other side: front to back, back to front, the short way round from wherever it is. */
    flip() {
      spin = 0;
      const half = Math.round(goal.yaw / Math.PI);
      goal.yaw = (half + 1) * Math.PI;
      ask();
    },
    /** Turns the shorter way round until `yaw` is in front. */
    face(yaw: number) {
      spin = 0;
      goal.yaw += Math.atan2(Math.sin(yaw - goal.yaw), Math.cos(yaw - goal.yaw));
      ask();
    },
    /** Glides in on a place in the body, or out to all of it. */
    look(at: { zoom: number; target: readonly [number, number, number] }) {
      goal = { ...goal, zoom: at.zoom, target: [...at.target] };
      ask();
    },
    /** The muscles under a finger, as the body stands now. */
    under(x: number, y: number, width: number, height: number, reach: number): Hit[] {
      return musclesUnderFinger(mesh, x, y, width, height, now, reach);
    },
    /** Where it is, so a body drawn again later comes back the way it was left. */
    view: (): BodyView => ({ yaw: goal.yaw % FULL_TURN, zoom: goal.zoom, target: [...goal.target] as [number, number, number] }),
    end,
  };
}
