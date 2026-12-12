import { useMemo } from "react";
import {
  StyleSheet,
  View,
} from "react-native";
import { Text } from "@/skins/text";
import { radarFromImpact } from "@swole-gpt/domain/muscles";
import type { StatsInclude } from "@swole-gpt/domain/set-types";
import type { WorkoutExercise } from "@swole-gpt/domain/workout";
import type { Skin } from "@/skins/schema";
import { useSkinStyles } from "@/skins/use-skin-styles";
import { MuscleMap3D } from "./muscle-map-3d";
import { MuscleRadar } from "./muscle-radar";
import { useMuscleImpact } from "./use-muscle-impact";

export function MuscleLoad({
  title,
  hint,
  exercises,
  include,
}: {
  title: string;
  hint: string;
  exercises: readonly WorkoutExercise[];
  include?: StatsInclude;
}) {
  const styles = useSkinStyles(createStyles);
  const { redness, impact } = useMuscleImpact(exercises, include);
  const radar = useMemo(() => radarFromImpact(impact), [impact]);

  return (
    <View style={styles.root}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.hint}>{hint}</Text>
      <MuscleMap3D redness={redness} size="week" />
      <MuscleRadar axes={radar} />
    </View>
  );
}

const createStyles = (skin: Skin) =>
  StyleSheet.create({
    root: {
      gap: skin.space[3],
      paddingHorizontal: skin.space[5],
    },
    title: {
      color: skin.colors.textStrong,
      fontSize: skin.type.title,
      fontWeight: skin.type.weight.bold,
    },
    hint: {
      color: skin.colors.textMuted,
      fontSize: skin.type.body,
    },
  });
