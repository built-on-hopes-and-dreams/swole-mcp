import type { MetricDef } from "../metrics";

export const WEIGHT_REPS: MetricDef[] = [
  { key: "weight", kind: "weight" },
  { key: "reps", kind: "count" },
];

export const PLANK_METRICS: MetricDef[] = [
  { key: "weight", kind: "weight", optional: true },
  { key: "duration", kind: "duration" },
];

export const TREADMILL_METRICS: MetricDef[] = [
  { key: "duration", kind: "duration" },
  { key: "distance", kind: "distance" },
  { key: "incline", kind: "degree" },
];

export const BODYWEIGHT_REPS: MetricDef[] = [
  { key: "reps", kind: "count" },
];

export const CARDIO_METRICS: MetricDef[] = [
  { key: "duration", kind: "duration" },
  { key: "distance", kind: "distance" },
];

export const HOLD_METRICS: MetricDef[] = [
  { key: "duration", kind: "duration" },
];
