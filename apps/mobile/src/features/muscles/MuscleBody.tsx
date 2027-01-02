import { Component, use, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import Storage from 'expo-sqlite/kv-store';
import { useIsFocused } from 'expo-router';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { leavesOfGroup, NO_WORK, muscleSlugLabel, totalWork, type MuscleSlug, type SideWork } from '@swole/shared';
import { haptic } from '../../lib/haptics';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { IconButton } from '../../ui/IconButton';
import { Skeleton } from '../../ui/Skeleton';
import { Body } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { PageMovesContext, useInView } from '../../ui/inView';
import type { BodyMesh } from './bodyFile';
import { FRONT, closeUp, type BodyView } from './camera';
import { createFirstStart } from './firstStart';
import { loadBody } from './load';
import { bodyLooks, inkOf, paletteOf, type BodyScale } from './looks';
import { createBodyRenderer } from './renderer';
import { createScene, type Scene } from './scene';
import { groupOf, tapped, type Selection } from './selection';
import { stage } from './stage';

const firstStart = createFirstStart(Storage);

/** How far a finger turns the body, radians per px. */
const TURN = 0.0125;
/** A drag is the body's once it is this far sideways; up or down past `UP_DOWN` first, it scrolls the page. */
const SIDEWAYS = 8;
const UP_DOWN = 10;
/** A fingertip's reach around the point it lands on, px. */
const REACH = 14;
/** A finger that lands this soon after the page moved is there to stop it, not to choose a muscle. */
const STOPS_MS = 160;
/** How far apart two taps can land and still be the same place, in half body heights at zoom 1. */
const WOBBLE = 0.07;
/** A body that can no longer be seen keeps its place this long, so a quick look elsewhere doesn't restart it. */
const LINGER_MS = 600;
/** On screen this long, the first start of a launch counts as a good one. */
const PROVEN_MS = 1500;
/** No picture after this long: say so instead of loading for ever. */
const GIVE_UP_MS = 12_000;

export interface MuscleBodyProps {
  /** Work per muscle, any unit: only how it compares counts. With `scale` trend, each side's `trendHeat`. */
  work: ReadonlyMap<MuscleSlug, SideWork>;
  scale?: BodyScale;
  selection: Selection | null;
  onSelect: (s: Selection | null) => void;
  height: number;
  /** What the picture shows, for a screen reader. */
  label: string;
}

/**
 * The 3D body (ADR 0067): drag sideways to turn it, tap to choose a group, then the muscle, then the
 * muscles behind it (selection.ts). It takes the graphics chip only while it is on screen, one body at a
 * time in the whole app, draws only when something changes, and shows a still placeholder of the same size
 * the rest of the time. If this phone can't draw it, it says so in its own box and nothing else changes.
 */
export function MuscleBody(props: MuscleBodyProps) {
  const [attempt, setAttempt] = useState(0);
  const again = () => {
    firstStart.allow();
    setAttempt((n) => n + 1);
  };
  if (firstStart.held()) return <CantShow height={props.height} said="The 3D body is off: the app closed the last time it started." action="Start it" onPress={again} />;
  const failed = <CantShow height={props.height} said="The 3D body couldn't start on this phone." action="Try again" onPress={again} />;
  return (
    <Contained key={attempt} failed={failed}>
      <Live {...props} failed={failed} />
    </Contained>
  );
}

/** Keeps a fault while drawing the body's own views inside its box. */
class Contained extends Component<{ failed: ReactNode; children: ReactNode }, { broke: boolean }> {
  override state = { broke: false };
  static getDerivedStateFromError() {
    return { broke: true };
  }
  override render() {
    return this.state.broke ? this.props.failed : this.props.children;
  }
}

function CantShow({ height, said, action, onPress }: { height: number; said: string; action: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <View style={{ minHeight: height, alignItems: 'center', justifyContent: 'center', gap: t.space.sm, padding: t.space.lg }}>
      <Body tone="muted" style={{ textAlign: 'center' }}>
        {said}
      </Body>
      <TextButton label={action} onPress={onPress} />
    </View>
  );
}

/** Whether this body is the one that may draw now: seen, on the open screen, the app in front, and the latest of them. */
function useOnStage(inView: boolean): boolean {
  const id = useId();
  const me = useMemo(() => Symbol(id), [id]);
  const focused = useIsFocused();
  const [front, setFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFront(s !== 'background'));
    return () => sub.remove();
  }, []);
  const wanted = inView && focused && front;
  useEffect(() => {
    if (wanted) return stage.enter(me);
    const timer = setTimeout(() => stage.leave(me), LINGER_MS);
    return () => clearTimeout(timer);
  }, [wanted, me]);
  useEffect(() => () => stage.leave(me), [me]);
  return useSyncExternalStore(stage.subscribe, () => stage.on() === me);
}

function Live({ work, scale = 'work', selection, onSelect, height, label, failed }: MuscleBodyProps & { failed: ReactNode }) {
  const t = useTheme();
  const still = useReducedMotion();
  const { ref, inView, onLayout } = useInView(0);
  const onStage = useOnStage(inView);
  const [mesh, setMesh] = useState<BodyMesh | null>(null);
  const [broke, setBroke] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [width, setWidth] = useState(0);
  const scene = useRef<Scene | null>(null);
  const kept = useRef<BodyView | null>(null);

  useEffect(() => {
    if (!onStage || mesh) return;
    let gone = false;
    loadBody().then(
      (m) => gone || setMesh(m),
      () => gone || setBroke(true),
    );
    return () => {
      gone = true;
    };
  }, [onStage, mesh]);

  const palette = useMemo(() => paletteOf(t, scale), [t, scale]);
  const slugs = useMemo(() => mesh?.muscles.map((m) => m.slug) ?? [], [mesh]);
  const chosen = selection?.chosen ?? null;
  const paint = useMemo(() => bodyLooks(slugs, work, chosen, scale), [slugs, work, chosen, scale]);
  const painted = useRef(paint);
  painted.current = paint;
  useEffect(() => scene.current?.paint(paint), [paint]);
  // Chosen here or in the list beside it: the view comes in at the height of the finger, and goes back out with the choice.
  const at = selection?.spot?.[1] ?? null;
  const aim = useMemo(() => (at === null ? { zoom: 1, target: FRONT.target } : closeUp(at, width / height)), [at, width, height]);
  useEffect(() => scene.current?.look(aim), [aim]);
  // Chosen by name, it may be on the far side.
  const byName = selection && !selection.spot ? groupOf(selection.chosen) : null;
  useEffect(() => {
    if (byName && mesh) scene.current?.face(facing(mesh, new Map(leavesOfGroup(byName).map((slug) => [slug, { left: 1, right: 1 }]))));
  }, [byName, mesh]);

  const live = onStage && mesh !== null && width > 0;
  const close = () => {
    if (!scene.current) return;
    kept.current = scene.current.view();
    scene.current.end();
    scene.current = null;
  };
  // The mark goes down before the 3D view exists, since making it is the part that could end the app.
  if (live && !scene.current && !drawn) firstStart.starting();
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => {
      if (!scene.current) setBroke(true);
    }, GIVE_UP_MS);
    return () => {
      clearTimeout(timer);
      close();
      setDrawn(false);
      firstStart.fine(false);
    };
  }, [live]);
  useEffect(() => {
    if (!drawn) return;
    const timer = setTimeout(() => firstStart.fine(true), PROVEN_MS);
    return () => clearTimeout(timer);
  }, [drawn]);

  const fail = () => {
    close();
    firstStart.fine(false);
    setBroke(true);
  };
  // Also called when Android took the surface away and gave a new one back: a new scene, as it was left.
  const begin = (gl: ExpoWebGLRenderingContext) => {
    if (!mesh) return;
    close();
    try {
      const renderer = createBodyRenderer(gl, mesh, inkOf(palette));
      if (!renderer) return;
      const start = kept.current ?? { ...FRONT, yaw: facing(mesh, work) };
      let first = true;
      scene.current = createScene(
        {
          mesh,
          renderer,
          still,
          present: () => {
            gl.endFrameEXP();
            if (first) setDrawn(true);
            first = false;
          },
          frame: (fn) => {
            const id = requestAnimationFrame(fn);
            return () => cancelAnimationFrame(id);
          },
          onFail: fail,
        },
        { ...start, looks: painted.current },
      );
      scene.current.look(aim);
    } catch {
      fail();
    }
  };

  const page = use(PageMovesContext);
  const moved = useRef(0);
  const stopping = useRef(false);
  useEffect(() => page?.subscribe(() => (moved.current = Date.now())), [page]);
  const touch = () => {
    stopping.current = Date.now() - moved.current < STOPS_MS;
  };
  const tap = (x: number, y: number) => {
    const s = scene.current;
    if (!s || !mesh || stopping.current) return;
    const hits = s.under(x, y, width, height, REACH);
    const next = tapped(selection, hits.length ? { through: hits.map((h) => mesh.muscles[h.muscle]!.slug), spot: hits[0]!.at } : null, WOBBLE / s.view().zoom);
    if (next === selection) return;
    haptic('card');
    onSelect(next);
  };
  const turn = (by: number) => scene.current?.turn(by);
  const fling = (speed: number) => scene.current?.fling(speed);

  const pan = usePanGesture({
    enabled: live,
    activeOffsetX: [-SIDEWAYS, SIDEWAYS],
    failOffsetY: [-UP_DOWN, UP_DOWN],
    onUpdate: (e) => {
      'worklet';
      scheduleOnRN(turn, e.changeX * TURN);
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(fling, e.velocityX * TURN);
    },
  });
  const press = useTapGesture({
    enabled: live,
    maxDistance: SIDEWAYS,
    onBegin: () => {
      'worklet';
      scheduleOnRN(touch);
    },
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(tap, e.x, e.y);
    },
  });
  const gesture = useExclusiveGestures(pan, press);

  if (broke) return failed;
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
        onLayout();
      }}
      style={{ height, overflow: 'hidden' }}
    >
      {live ? <GLView key={width} pointerEvents="none" style={{ position: 'absolute', width, height }} onContextCreate={begin} /> : null}
      {drawn && live ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', width: '100%', height, alignItems: 'center' }}>
          <Skeleton still={!onStage} width={height * 0.42} height={height} style={{ borderRadius: t.radius.md }} />
        </View>
      )}
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={chosen ? `${label} ${muscleSlugLabel(chosen.kind === 'group' ? chosen.id : chosen.slug)} chosen.` : label}
          style={{ position: 'absolute', width: '100%', height }}
        />
      </GestureDetector>
      {chosen ? (
        <View style={{ position: 'absolute', left: 0, bottom: 0 }}>
          <Chip label="Whole body" onPress={() => onSelect(null)} />
        </View>
      ) : null}
      <View style={{ position: 'absolute', right: 0, bottom: 0 }}>
        <IconButton glyph="swap" size={18} accessibilityLabel="Turn the body around" disabled={!live} onPress={() => scene.current?.flip()} />
      </View>
    </View>
  );
}

/** It opens on the side that did more of the work, a little turned so it reads as a solid body. */
export function facing(mesh: BodyMesh, work: ReadonlyMap<MuscleSlug, SideWork>): number {
  const TILT = 0.35;
  let front = 0;
  for (const m of mesh.muscles) front += totalWork(work.get(m.slug) ?? NO_WORK) * Math.sign(m.box[2]! + m.box[5]!);
  return front < 0 ? Math.PI + TILT : TILT;
}
