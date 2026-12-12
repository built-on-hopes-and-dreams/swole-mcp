import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSharedValue, Worklets } from "react-native-worklets-core";
import * as Haptics from "expo-haptics";
import { useIsFocused } from "expo-router";
import {
  Camera,
  DefaultLight,
  FilamentScene,
  FilamentView,
  ModelRenderer,
  RenderCallbackContext,
  useFilamentContext,
  useModel,
  useWorkletEffect,
  type Entity,
  type FilamentAsset,
  type Float4,
} from "react-native-filament";
import {
  MUSCLE_SLUGS,
  type MuscleRedness,
  type MuscleRoles,
  type MuscleSlug,
} from "@swole-gpt/domain/muscles";
import { useSkin } from "@/skins/use-skin";
import {
  muscleMapIdleColor,
  rgbaFromRedness,
  rgbaFromRoles,
  rgbaFromSelected,
  rgbaFromTrends,
  type MuscleRgba,
  type MuscleTrends,
} from "./color";
import { MuscleMapGlitter } from "./muscle-map-glitter";
import {
  loadMusclePickAtlas,
  type MusclePickAtlas,
} from "./muscle-pick-mesh";
import {
  advanceMuscleSelection,
  slugsAlongDisplayPoint,
  slugsOfSelection,
  type MuscleMapSelection,
} from "./pick-muscle";

const MUSCLE_GLB = require("../../../assets/body/muscles.glb") as number;
const YAW_RAD_PER_PX = 0.014;
const ANALYTICS_CAMERA_Z = 3.5;
const ANALYTICS_FOCAL = 38;
const TAP_MAX_DISTANCE = 16;
const CAMERA_Y = 0.04;
const MUSCLE_ROUGHNESS = 0.62;
const PULSE_SECONDS = 0.55;
const PULSE_PEAK = 0.65;
/** Clamp per-frame time so a resumed choreographer does not skip the flash. */
const PULSE_MAX_STEP = 1 / 30;

const VIEWPORTS = {
  header: { height: 240, cameraZ: 3.35, focalLength: 38 },
  week: { height: 280, cameraZ: 3.35, focalLength: 38 },
  detail: { height: 260, cameraZ: 3.35, focalLength: 38 },
} as const;

export type MuscleMap3DSize = keyof typeof VIEWPORTS | "analytics";

type MuscleMap3DBase = {
  size?: MuscleMap3DSize;
  /** When false, drag-to-rotate is disabled. */
  interactive?: boolean;
  /**
   * Hidden boot-splash instance: not interactive, no load shimmer, and mounted
   * outside the navigator so it does not track screen focus.
   */
  warmup?: boolean;
  /** Keep the frame and load shimmer but do not build the 3D scene yet. */
  deferred?: boolean;
  /**
   * Fires once the body model loaded and Filament's queued asset work for it
   * has run, so the map can unmount without racing that work.
   */
  onReady?: () => void;
  onSelect?: (selection: MuscleMapSelection | null) => void;
};

type MuscleMap3DProps = MuscleMap3DBase &
  (
    | {
        redness: MuscleRedness;
        roles?: never;
        selected?: never;
        trends?: never;
      }
    | {
        roles: MuscleRoles;
        redness?: never;
        selected?: never;
        trends?: never;
      }
    | {
        selected: MuscleMapSelection | null;
        trends?: MuscleTrends;
        redness?: never;
        roles?: never;
      }
  );

const EMPTY_REDNESS = Object.fromEntries(
  MUSCLE_SLUGS.map((slug) => [slug, 0]),
) as MuscleRedness;

function analyticsHeight(width: number): number {
  return Math.min(640, Math.round(width * 1.45));
}

function useMuscleMapRgba(
  redness: MuscleRedness | undefined,
  roles: MuscleRoles | undefined,
  selected: MuscleMapSelection | null | undefined,
  trends: MuscleTrends | undefined,
): MuscleRgba {
  const { skin } = useSkin();
  return useMemo(() => {
    const idle = muscleMapIdleColor(
      skin.colors.surfaceCard,
      skin.colors.textMuted,
    );
    if (roles != null) {
      return rgbaFromRoles(
        roles,
        idle,
        skin.colors.danger,
        skin.colors.setType.cooldown,
      );
    }
    if (redness != null) {
      return rgbaFromRedness(redness, idle, skin.colors.danger);
    }
    if (selected != null) {
      return rgbaFromSelected(
        slugsOfSelection(selected),
        idle,
        skin.colors.accent,
      );
    }
    if (trends != null) {
      return rgbaFromTrends(
        trends,
        idle,
        skin.colors.success,
        skin.colors.medalGold,
        skin.colors.danger,
      );
    }
    return rgbaFromRedness(EMPTY_REDNESS, idle, skin.colors.danger);
  }, [
    redness,
    roles,
    selected,
    skin.colors.accent,
    skin.colors.danger,
    skin.colors.medalGold,
    skin.colors.setType.cooldown,
    skin.colors.success,
    skin.colors.surfaceCard,
    skin.colors.textMuted,
    trends,
  ]);
}

type MuscleEntity = { slug: MuscleSlug; entity: Entity };

function rgbaKey(rgba: MuscleRgba): string {
  return MUSCLE_SLUGS.map((slug) => rgba[slug].join(",")).join(";");
}

/**
 * Surface material setup, once per loaded asset. Filament's `useWorkletEffect`
 * re-runs only when the worklet's captured values change.
 */
function MuscleSurface({ asset }: { asset: FilamentAsset }) {
  const { renderableManager } = useFilamentContext();
  const entities = useMemo(() => asset.getRenderableEntities(), [asset]);
  useWorkletEffect(() => {
    "worklet";
    try {
      for (const entity of entities) {
        const primitives = renderableManager.getPrimitiveCount(entity);
        for (let i = 0; i < primitives; i++) {
          const material = renderableManager.getMaterialInstanceAt(entity, i);
          material.setTransparencyMode("default");
          material.setCullingMode("back");
        }
      }
    } catch (error) {
      console.warn("[muscle-map] surface setup failed", error);
    }
  });
  return null;
}

function useMuscleEntities(asset: FilamentAsset | null) {
  return useMemo<readonly MuscleEntity[]>(
    () =>
      asset == null
        ? []
        : MUSCLE_SLUGS.flatMap((slug) => {
            const entity = asset.getFirstEntityByName(slug);
            return entity == null ? [] : [{ slug, entity }];
          }),
    [asset],
  );
}

type PulseTarget = {
  muscles: readonly MuscleEntity[];
  key: string;
  entities: Entity[];
  colors: Float4[];
};

const EMPTY_ENTITIES: Entity[] = [];
const EMPTY_COLORS: Float4[] = [];

/**
 * Selection flash: the newly selected muscles glow toward white and settle
 * into their highlight colour. Driven from Filament's render loop, so it
 * starts on the next frame after the tap without waiting on React.
 */
function SelectionPulse({
  muscles,
  selected,
  rgba,
}: {
  muscles: readonly MuscleEntity[];
  selected: MuscleMapSelection | null;
  rgba: MuscleRgba;
}) {
  const { renderableManager } = useFilamentContext();
  const picked: ReadonlySet<string> =
    selected == null ? new Set<string>() : slugsOfSelection(selected);
  // The selection starts a flash; the target also tracks the final colours so
  // a colour change mid-flash (e.g. skin switch) still ends on the fresh one.
  const selectionKey = [...picked].join(",");
  const hits = muscles.filter((muscle) => picked.has(muscle.slug));
  const key = `${selectionKey}|${hits
    .map((muscle) => rgba[muscle.slug].join(","))
    .join(";")}`;
  const [target, setTarget] = useState<PulseTarget | null>(null);
  if (target?.muscles !== muscles || target.key !== key) {
    setTarget({
      muscles,
      key,
      entities: hits.map((muscle) => muscle.entity),
      colors: hits.map((muscle) => {
        const [r, g, b, a] = rgba[muscle.slug];
        return [r, g, b, a];
      }),
    });
  }

  const remaining = useSharedValue(0);
  useEffect(() => {
    remaining.value = selectionKey === "" ? 0 : PULSE_SECONDS;
  }, [remaining, selectionKey]);

  const entities = target?.entities ?? EMPTY_ENTITIES;
  const colors = target?.colors ?? EMPTY_COLORS;
  RenderCallbackContext.useRenderCallback(
    (frameInfo) => {
      "worklet";
      const left = remaining.value;
      if (left <= 0 || entities.length === 0) {
        return;
      }
      const dt = Math.min(frameInfo.timeSinceLastFrame, PULSE_MAX_STEP);
      const next = Math.max(0, left - dt);
      remaining.value = next;
      const glow = PULSE_PEAK * Math.sin(Math.PI * (1 - next / PULSE_SECONDS));
      try {
        for (let i = 0; i < entities.length; i++) {
          const [r, g, b, a] = colors[i];
          renderableManager
            .getMaterialInstanceAt(entities[i], 0)
            .setFloat4Parameter("baseColorFactor", [
              r + (1 - r) * glow,
              g + (1 - g) * glow,
              b + (1 - b) * glow,
              a,
            ]);
        }
      } catch {
        remaining.value = 0;
      }
    },
    [colors, entities, remaining, renderableManager],
  );
  return null;
}

type MuscleColorSet = {
  muscles: readonly MuscleEntity[];
  key: string;
  entities: Entity[];
  colors: Float4[];
};

/**
 * Muscle colours as a single Filament dispatch, and only when the colours
 * actually change.
 *
 * Every worklet dispatch makes react-native-worklets-core re-evaluate the
 * worklet source in the Filament Hermes runtime. The previous per-muscle
 * `<EntitySelector materialParameters>` tree dispatched one worklet per muscle
 * (96) on every render, which grew native memory until the FilamentRenderer
 * thread aborted with Scudo "internal map failure (Out of memory)".
 *
 * `useWorkletEffect` keys on the worklet's captured values, so the captured
 * arrays live in state that only changes when the colour content does.
 */
function MuscleColors({
  muscles,
  rgba,
}: {
  muscles: readonly MuscleEntity[];
  rgba: MuscleRgba;
}) {
  const { renderableManager } = useFilamentContext();
  const [colorSet, setColorSet] = useState<MuscleColorSet | null>(null);
  // Derived during render (React's "store information from previous renders"
  // pattern), so the dispatch goes out in the same commit as the change.
  const key = rgbaKey(rgba);
  if (colorSet?.muscles !== muscles || colorSet.key !== key) {
    setColorSet({
      muscles,
      key,
      entities: muscles.map((muscle) => muscle.entity),
      colors: muscles.map((muscle) => {
        const [r, g, b, a] = rgba[muscle.slug];
        return [r, g, b, a];
      }),
    });
  }

  const entities = colorSet?.entities ?? null;
  const colors = colorSet?.colors ?? null;
  useWorkletEffect(() => {
    "worklet";
    if (entities == null || colors == null) {
      return;
    }
    try {
      for (let i = 0; i < entities.length; i++) {
        const material = renderableManager.getMaterialInstanceAt(
          entities[i],
          0,
        );
        material.setFloat4Parameter("baseColorFactor", colors[i]);
        material.setFloatParameter("roughnessFactor", MUSCLE_ROUGHNESS);
        material.setFloatParameter("metallicFactor", 0);
      }
    } catch (error) {
      console.warn("[muscle-map] muscle colours failed", error);
    }
  });
  return null;
}

/**
 * Stops the frame loop while the screen is not focused. Stack screens stay
 * mounted under the one on top; without this each hidden body keeps drawing
 * at display rate.
 *
 * The stop is asserted from the render callback, so it also holds when the
 * scene mounts unfocused or FilamentView restarts the choreographer after a
 * surface/callback change. `start()` only runs on a real blur → focus edge:
 * a start in the same frame as a stop would leave two frame chains running.
 */
function PauseWhenBlurred() {
  const focused = useIsFocused();
  const { choreographer } = useFilamentContext();
  const paused = useSharedValue(!focused);
  const wasFocused = useRef(focused);
  useEffect(() => {
    paused.value = !focused;
    if (focused && !wasFocused.current) {
      choreographer.start();
    }
    wasFocused.current = focused;
  }, [choreographer, focused, paused]);
  RenderCallbackContext.useRenderCallback(() => {
    "worklet";
    if (paused.value) {
      choreographer.stop();
    }
  }, [choreographer, paused]);
  return null;
}

/**
 * One scene: fixed camera + lights, body yaw via render-callback transform.
 * Camera orbit is intentionally not used — it makes lighting appear to spin.
 */
function MuscleScene({
  rgba,
  cameraZ,
  focalLength,
  interactive,
  warmup,
  selected,
  onSelect,
  onReady,
  onModelSettled,
}: {
  rgba: MuscleRgba;
  cameraZ: number;
  focalLength: number;
  interactive: boolean;
  warmup: boolean;
  selected: MuscleMapSelection | null;
  onSelect?: (selection: MuscleMapSelection | null) => void;
  onReady: () => void;
  onModelSettled?: () => void;
}) {
  const model = useModel(MUSCLE_GLB);
  const loaded = model.state === "loaded";
  // Declared after useModel, so this job queues behind useModel's own asset
  // work (releaseSourceData, addAssetEntities) on the serial Filament worklet
  // queue. When it reports back, unmounting can no longer race that work.
  const settledOnJs = useMemo(
    () =>
      Worklets.createRunOnJS(() => {
        onModelSettled?.();
      }),
    [onModelSettled],
  );
  useWorkletEffect(() => {
    "worklet";
    if (loaded) {
      settledOnJs();
    }
  });
  const muscles = useMuscleEntities(
    model.state === "loaded" ? model.asset : null,
  );
  useEffect(() => {
    if (model.state !== "loaded") {
      return;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        onReady();
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [model.state, onReady]);
  const { transformManager } = useFilamentContext();
  const rootEntity = model.state === "loaded" ? model.rootEntity : null;
  const boundingBox = model.state === "loaded" ? model.boundingBox : null;

  const yaw = useSharedValue(0);
  const yawAtDragStart = useRef(0);
  const overlaySize = useRef({ width: 0, height: 0 });
  const pickAtlas = useRef<MusclePickAtlas | null>(null);
  const pickStack = useRef<readonly MuscleSlug[]>([]);

  useEffect(() => {
    if (selected == null) {
      pickStack.current = [];
    }
  }, [selected]);

  useEffect(() => {
    if (onSelect == null) {
      return;
    }
    let cancelled = false;
    void loadMusclePickAtlas()
      .then((atlas) => {
        if (!cancelled) {
          pickAtlas.current = atlas;
        }
      })
      .catch(() => {
        // Retry on the next mount; taps stay misses until the atlas loads.
      });
    return () => {
      cancelled = true;
    };
  }, [onSelect]);

  // Yaw is written on the JS thread (pan gesture) and read here on the Filament
  // render thread. It must not use `yaw.addListener`: worklets-core runs
  // listeners on the runtime that writes the value, so a Filament-runtime
  // listener fired from the JS thread segfaults Hermes. The transform is only
  // rewritten on frames where the yaw differs from what was last applied.
  const appliedYaw = useSharedValue(Number.NaN);
  useEffect(() => {
    appliedYaw.value = Number.NaN;
  }, [appliedYaw, boundingBox, rootEntity]);
  RenderCallbackContext.useRenderCallback(() => {
    "worklet";
    if (
      rootEntity == null ||
      boundingBox == null ||
      !transformManager.isValid
    ) {
      return;
    }
    const y = yaw.value;
    if (y === appliedYaw.value) {
      return;
    }
    try {
      transformManager.transformToUnitCube(rootEntity, boundingBox);
      if (y !== 0) {
        transformManager.setEntityRotation(rootEntity, y, [0, 1, 0], true);
      }
      appliedYaw.value = y;
    } catch {
      // Released between frames; the next mount re-applies.
    }
  }, [appliedYaw, boundingBox, rootEntity, transformManager, yaw]);

  const lastPickAt = useRef(0);
  const pickMuscle = useCallback(
    (x: number, y: number) => {
      const atlas = pickAtlas.current;
      if (
        atlas == null ||
        boundingBox == null ||
        onSelect == null
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastPickAt.current < 250) {
        return;
      }
      const { width, height } = overlaySize.current;
      const hits = slugsAlongDisplayPoint(
        atlas,
        x,
        y,
        width,
        height,
        {
          position: [0, CAMERA_Y, cameraZ],
          target: [0, 0, 0],
          up: [0, 1, 0],
          focalLengthMm: focalLength,
        },
        yaw.value,
        [boundingBox.center[0], boundingBox.center[1], boundingBox.center[2]],
        [
          boundingBox.halfExtent[0],
          boundingBox.halfExtent[1],
          boundingBox.halfExtent[2],
        ],
      );
      const next = advanceMuscleSelection(hits, selected, pickStack.current);
      pickStack.current = next.stack;
      if (next.selection == null) {
        if (selected == null) {
          return;
        }
        lastPickAt.current = now;
        onSelect(null);
        return;
      }
      lastPickAt.current = now;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onSelect(next.selection);
    },
    [boundingBox, cameraZ, focalLength, onSelect, selected, yaw],
  );

  const overlayGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .runOnJS(true)
      .enabled(interactive)
      .activeOffsetX([-8, 8])
      .failOffsetY([-20, 20])
      .onBegin(() => {
        yawAtDragStart.current = yaw.value;
      })
      .onUpdate((event) => {
        yaw.value = yawAtDragStart.current + event.translationX * YAW_RAD_PER_PX;
      });
    if (onSelect == null) {
      return pan;
    }
    const tap = Gesture.Tap()
      .runOnJS(true)
      .maxDistance(TAP_MAX_DISTANCE)
      .onStart((event) => {
        pickMuscle(event.x, event.y);
      });
    return Gesture.Exclusive(tap, pan);
  }, [interactive, onSelect, pickMuscle, yaw]);

  const scene = (
    <FilamentView style={styles.view} enableTransparentRendering>
      {warmup ? null : <PauseWhenBlurred />}
      {model.state === "loaded" ? (
        <>
          <MuscleSurface asset={model.asset} />
          <MuscleColors muscles={muscles} rgba={rgba} />
          {onSelect != null ? (
            <SelectionPulse muscles={muscles} selected={selected} rgba={rgba} />
          ) : null}
        </>
      ) : null}
      <DefaultLight />
      <Camera
        cameraPosition={[0, CAMERA_Y, cameraZ]}
        cameraTarget={[0, 0, 0]}
        cameraUp={[0, 1, 0]}
        focalLengthInMillimeters={focalLength}
      />
      <ModelRenderer model={model} />
    </FilamentView>
  );

  if (!interactive) {
    return scene;
  }

  return (
    <View style={styles.view} collapsable={false}>
      <View style={styles.view} pointerEvents="none">
        {scene}
      </View>
      <GestureDetector gesture={overlayGesture}>
        <View
          style={styles.gestureOverlay}
          collapsable={false}
          onLayout={(event) => {
            overlaySize.current = {
              width: event.nativeEvent.layout.width,
              height: event.nativeEvent.layout.height,
            };
          }}
          accessible={onSelect != null}
          accessibilityRole={
            onSelect != null ? "imagebutton" : undefined
          }
          accessibilityLabel={
            onSelect != null
              ? "Muscle map. Drag to rotate. Tap a muscle to select its group, tap again for that muscle."
              : undefined
          }
        />
      </GestureDetector>
    </View>
  );
}

export function MuscleMap3D({
  redness,
  roles,
  selected,
  trends,
  size = "header",
  interactive = true,
  warmup = false,
  deferred = false,
  onReady: onReadyProp,
  onSelect,
}: MuscleMap3DProps) {
  const { width } = useWindowDimensions();
  const viewport =
    size === "analytics"
      ? {
          height: analyticsHeight(width),
          cameraZ: ANALYTICS_CAMERA_Z,
          focalLength: ANALYTICS_FOCAL,
        }
      : VIEWPORTS[size];
  const rgba = useMuscleMapRgba(redness, roles, selected, trends);
  const [bodyReady, setBodyReady] = useState(false);
  const onReady = useCallback(() => {
    setBodyReady(true);
  }, []);
  const touchable = interactive && !warmup;

  return (
    <View
      style={[styles.frame, { height: viewport.height }]}
      collapsable={false}
      pointerEvents={touchable ? "auto" : "none"}
    >
      {deferred ? null : (
        <FilamentScene postProcessing={false}>
          <MuscleScene
            rgba={rgba}
            cameraZ={viewport.cameraZ}
            focalLength={viewport.focalLength}
            interactive={touchable}
            warmup={warmup}
            selected={selected ?? null}
            onSelect={onSelect}
            onReady={onReady}
            onModelSettled={onReadyProp}
          />
        </FilamentScene>
      )}
      {warmup ? null : <MuscleMapGlitter active={!bodyReady} />}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: "transparent",
  },
  view: {
    flex: 1,
  },
  gestureOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "transparent",
  },
});
