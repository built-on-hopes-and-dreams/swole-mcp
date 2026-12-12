import { useMemo } from "react";
import {
  evaluateMuscleImpact,
  rednessFromImpact,
  type MuscleImpactResult,
  type MuscleRedness,
} from "@swole-gpt/domain/muscles";
import type { StatsInclude } from "@swole-gpt/domain/set-types";
import type { WorkoutExercise } from "@swole-gpt/domain/workout";
import { usePreferencesStore } from "@/stores/preferences-store";

export function useMuscleImpact(
  exercises: readonly WorkoutExercise[],
  includeOverride?: StatsInclude,
): MuscleImpactResult & { redness: MuscleRedness } {
  const prefsInclude = usePreferencesStore(
    (state) => state.preferences.stats.include,
  );
  const include = includeOverride ?? prefsInclude;

  return useMemo(() => {
    const result = evaluateMuscleImpact({
      exercises,
      include,
    });
    return { ...result, redness: rednessFromImpact(result.impact) };
  }, [exercises, include]);
}
