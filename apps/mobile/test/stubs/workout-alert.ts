// Stands in for modules/workout-alert in render tests: keeps what the phone was asked to play.
export const played: { plan: { beeps: number[]; cues: { at: number; say: string }[] } | null } = { plan: null };
export const WorkoutAlert = {
  prepare() {},
  schedule(plan: string) {
    played.plan = JSON.parse(plan);
  },
  cancel() {
    played.plan = null;
  },
  voice: () => 'ready' as const,
  say() {},
};
