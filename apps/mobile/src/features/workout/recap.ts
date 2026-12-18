import { recordAchievements, setType, setVolumeKg, type StatContext, type Workout, type WorkoutRecord } from '@swole/shared';

/** How much the number moved since last time, as a share (0.12 = 12% more); null with nothing to compare. */
export function changeFrom(now: number, before: number): number | null {
  if (!(before > 0)) return null;
  return (now - before) / before;
}

/** "+12%", "-4%", "Same" for a change share. */
export function changeText(share: number): string {
  const pct = Math.round(share * 100);
  if (pct === 0) return 'Same';
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

export interface ExerciseLine {
  id: string;
  exerciseId: string;
  name: string;
  /** Its sets (a saved workout keeps only the sets that were done). */
  sets: number;
  /** Volume of its done sets that count (no warm-ups or cool-downs), kg; null when none has a volume (a plank, a run). */
  volumeKg: number | null;
  /** Its sets against the exercise with the most, 0 → 1: how the effort spread. */
  weight: number;
  /** Best medal it earned in this workout (1 gold … 3 bronze), or null. */
  medal: 1 | 2 | 3 | null;
}

/** One line per exercise of a finished workout, in its order (ADR 0040, the recap's breakdown). */
/** Records as a friend may see them: a figure that carries hidden body data has no value (S8). */
type SeenRecord = Omit<WorkoutRecord, 'value'> & { value: number | null };

export function exerciseLines(w: Pick<Workout, 'exercises'> & { records: readonly SeenRecord[] }, ctx: StatContext): ExerciseLine[] {
  const medals = new Map<string, 1 | 2 | 3>();
  for (const a of recordAchievements(w.records)) {
    const had = medals.get(a.exerciseInstanceId);
    if (!had || a.rank < had) medals.set(a.exerciseInstanceId, a.rank);
  }
  const lines = w.exercises.map((e) => {
    let volume: number | null = null;
    for (const s of e.sets) {
      if (!setType(s.type).counts) continue;
      const v = setVolumeKg(e, s, ctx);
      if (v != null) volume = (volume ?? 0) + v;
    }
    return { id: e.id, exerciseId: e.exerciseId, name: e.name, sets: e.sets.length, volumeKg: volume, weight: 0, medal: medals.get(e.id) ?? null };
  });
  const most = Math.max(0, ...lines.map((l) => l.sets));
  for (const l of lines) l.weight = most > 0 ? l.sets / most : 0;
  return lines;
}
