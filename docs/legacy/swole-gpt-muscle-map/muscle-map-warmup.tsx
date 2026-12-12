import { StyleSheet, View } from "react-native";
import { MUSCLE_SLUGS, type MuscleRedness } from "@swole-gpt/domain/muscles";
import { MuscleMap3D } from "./muscle-map-3d";

const IDLE = Object.fromEntries(
  MUSCLE_SLUGS.map((slug) => [slug, 0]),
) as MuscleRedness;

/**
 * Real in-tree Filament scene used only while the boot splash is opaque.
 * Warms the native engine and GLB so the first on-screen body starts faster.
 * Not a display instance: the caller parks it off-screen once the splash
 * fades, and unmounts it after `onReady` (Filament finished its asset work).
 * Unmounting between the model load and that work reports a released-pointer
 * error.
 */
export function MuscleMapWarmup({ onReady }: { onReady: () => void }) {
  return (
    <View pointerEvents="none" collapsable={false} style={styles.park}>
      <MuscleMap3D redness={IDLE} size="week" warmup onReady={onReady} />
    </View>
  );
}

const styles = StyleSheet.create({
  park: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 280,
  },
});
