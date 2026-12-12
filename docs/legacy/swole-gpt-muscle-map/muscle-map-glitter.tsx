import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Canvas, Circle } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { colord } from "colord";
import { standardMotion } from "@/skins/layout/standard";
import { useSkin } from "@/skins/use-skin";
import {
  createGlitterSpecks,
  type GlitterSpeck,
} from "./glitter-specks";

const LOOP_MS = 2600;

function wrap01(value: number): number {
  "worklet";
  return value - Math.floor(value);
}

function SpeckDot({
  speck,
  clock,
  width,
  height,
  cool,
  hot,
}: {
  speck: GlitterSpeck;
  clock: SharedValue<number>;
  width: number;
  height: number;
  cool: string;
  hot: string;
}) {
  const travel = useDerivedValue(() => wrap01(clock.value + speck.phase));
  const cx = useDerivedValue(() => {
    const t = travel.value;
    return (
      speck.x * width + Math.sin(t * Math.PI * 2) * speck.sway * width
    );
  });
  const cy = useDerivedValue(() => (1 - travel.value) * height);
  const opacity = useDerivedValue(() => {
    const t = travel.value;
    const rise = t < 0.14 ? t / 0.14 : t > 0.82 ? (1 - t) / 0.18 : 1;
    const twinkle =
      0.4 +
      0.6 * (0.5 + 0.5 * Math.sin(t * Math.PI * 10 + speck.phase * 14));
    return rise * twinkle;
  });
  const radius = useDerivedValue(() => {
    const t = travel.value;
    return speck.size * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(t * Math.PI * 6)));
  });

  return (
    <Circle
      cx={cx}
      cy={cy}
      r={radius}
      color={speck.hot ? hot : cool}
      opacity={opacity}
    />
  );
}

/**
 * Rising glitter column while the Filament body is still empty.
 * Transparent overlay — not a 2D silhouette, not an opaque box.
 */
export function MuscleMapGlitter({ active }: { active: boolean }) {
  const { skin } = useSkin();
  const specks = useMemo(() => createGlitterSpecks(), []);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [mounted, setMounted] = useState(true);
  const clock = useSharedValue(0);
  const veil = useSharedValue(1);
  const cool = colord(skin.colors.textStrong).alpha(0.72).toRgbString();
  const hot = colord(skin.colors.accent).alpha(0.95).toRgbString();

  useEffect(() => {
    clock.value = withRepeat(
      withTiming(1, { duration: LOOP_MS, easing: Easing.linear }),
      -1,
      false,
    );
  }, [clock]);

  useEffect(() => {
    if (active) {
      setMounted(true);
      veil.value = 1;
      return;
    }
    veil.value = withTiming(
      0,
      { duration: standardMotion.reveal, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) {
          runOnJS(setMounted)(false);
        }
      },
    );
  }, [active, veil]);

  const veilStyle = useAnimatedStyle(() => ({
    opacity: veil.value,
  }));

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setBox((current) =>
      current.width === width && current.height === height
        ? current
        : { width, height },
    );
  };

  if (!mounted) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents="none"
      onLayout={onLayout}
      style={[styles.overlay, veilStyle]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {box.width > 0 && box.height > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          {specks.map((speck, index) => (
            <SpeckDot
              key={index}
              speck={speck}
              clock={clock}
              width={box.width}
              height={box.height}
              cool={cool}
              hot={hot}
            />
          ))}
        </Canvas>
      ) : (
        <View />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
  },
});
