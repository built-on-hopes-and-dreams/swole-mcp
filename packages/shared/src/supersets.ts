/**
 * Supersets (ADR 0070): exercises of one plan (a workout or a template) done together. The exercises
 * share a `supersetId`, and every set of theirs has a place among all the group's sets (`turn`), so the
 * order is the lifter's own: A B A B, or A A B, whatever they chose. Everything that walks a plan in
 * the order it is trained (the cards, auto-advance, "Next: …") walks its blocks.
 */
import { byPosition, freshKeys, keyBetween } from './db/positions.ts';
import type { WorkoutExercise, WorkoutSet } from './workout.ts';

/** Exercises one superset may hold. */
export const SUPERSET_MAX = 10;

/** A set of a block, with its exercise and its number there. */
export interface Turn<E extends WorkoutExercise = WorkoutExercise> {
  exercise: E;
  /** The exercise's place in the superset: its letter and its colour. */
  member: number;
  set: E['sets'][number];
  /** The set's index in its own exercise. */
  index: number;
}

/** One thing to do before the next: an exercise by itself, or a superset. */
export interface Block<E extends WorkoutExercise = WorkoutExercise> {
  /** The superset's id, or the exercise's. */
  key: string;
  superset: boolean;
  exercises: E[];
  /** Every set, in the order it is done. */
  turns: Turn<E>[];
}

/** The letter an exercise goes by in its superset: A, B, C… */
export const memberLetter = (member: number) => String.fromCharCode(65 + member);

const byTurn = <T extends Pick<Turn, 'set' | 'member' | 'index'>>(a: T, b: T) =>
  byPosition({ position: a.set.turn!, id: a.set.id }, { position: b.set.turn!, id: b.set.id });

/** The plan as blocks, in order. A superset stands where its first exercise does. */
export function blocksOf<E extends WorkoutExercise>(exercises: readonly E[]): Block<E>[] {
  const groups = new Map<string, E[]>();
  for (const e of exercises) if (e.supersetId) groups.set(e.supersetId, [...(groups.get(e.supersetId) ?? []), e]);
  const out: Block<E>[] = [];
  const seen = new Set<string>();
  for (const e of exercises) {
    const members = (e.supersetId && groups.get(e.supersetId)) || [e];
    // One exercise left of a group (the others were removed, or none of their sets were done) is an exercise by itself.
    const superset = members.length > 1;
    const key = superset ? e.supersetId! : e.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const turns = members.flatMap((x, member) => x.sets.map((set, index) => ({ exercise: x, member, set, index })));
    out.push({ key, superset, exercises: members, turns: superset ? turns.sort(byTurn) : turns });
  }
  return out;
}

/** The block an exercise is in. */
export const blockOf = <E extends WorkoutExercise>(exercises: readonly E[], instanceId: string): Block<E> | undefined =>
  blocksOf(exercises).find((b) => b.exercises.some((e) => e.id === instanceId));

/** Sets that belong together in a round: a set with the drop sets after it, or a left and right pair. */
function rounds(sets: readonly WorkoutSet[]): { before: WorkoutSet[]; rounds: WorkoutSet[][]; after: WorkoutSet[] } {
  const before: WorkoutSet[] = [];
  const after: WorkoutSet[] = [];
  const out: WorkoutSet[][] = [];
  let side: 'left' | 'right' | null = null; // waiting for its pair
  for (const s of sets) {
    if (s.type === 'warmup' && !out.length) {
      before.push(s);
      continue;
    }
    if (s.type === 'cooldown') {
      after.push(s);
      continue;
    }
    const pairs: boolean = (s.type === 'left' || s.type === 'right') && side !== null && side !== s.type;
    if (out.length && (s.type === 'drop' || pairs)) out.at(-1)!.push(s);
    else out.push([s]);
    side = (s.type === 'left' || s.type === 'right') && !pairs ? s.type : null;
  }
  return { before, rounds: out, after };
}

/** The usual order of a new superset: everyone's warm-ups, then round by round, then the cool-downs. */
export function roundOrder(exercises: readonly Pick<WorkoutExercise, 'sets'>[]): WorkoutSet[] {
  const each = exercises.map((e) => rounds(e.sets));
  const most = Math.max(0, ...each.map((x) => x.rounds.length));
  return [
    ...each.flatMap((x) => x.before),
    ...Array.from({ length: most }, (_, i) => each.flatMap((x) => x.rounds[i] ?? [])).flat(),
    ...each.flatMap((x) => x.after),
  ];
}

/** True when you go straight on from this set to the next one of the superset: no rest between. */
const straightOn = (at: Pick<Turn, 'member' | 'set'>, next: Pick<Turn, 'member' | 'set'> | undefined) =>
  !!next && (next.member > at.member || (next.member === at.member && (next.set.type === 'drop' || (at.set.type === 'left' && next.set.type === 'right') || (at.set.type === 'right' && next.set.type === 'left'))));

/**
 * The rests of a superset: none between its exercises, and one after each round, the longest any of
 * its sets had. Written into the sets, so what is planned is what the timer does and each stays editable.
 */
function withRoundRests(turns: readonly Turn[]): Map<string, number | null> {
  const longest = Math.max(0, ...turns.map((x) => x.set.restSec ?? 0)) || null;
  return new Map(turns.map((x, i) => [x.set.id, straightOn(x, turns[i + 1]) ? null : longest]));
}

const edited = <E extends WorkoutExercise>(e: E, supersetId: string | null, set: (s: E['sets'][number]) => E['sets'][number]): E => ({ ...e, supersetId, sets: e.sets.map(set) });
const alone = <E extends WorkoutExercise>(e: E): E => (e.supersetId === null && e.sets.every((s) => s.turn === null) ? e : edited(e, null, (s) => ({ ...s, turn: null })));

/** Fresh places for a whole order. */
function placed(order: readonly { id: string }[]): Map<string, string> {
  const keys = freshKeys(order.length);
  return new Map(order.map((s, i) => [s.id, keys[i]!]));
}

export interface SupersetOf {
  id: string;
  /** Its exercises, in order: two or more. */
  instanceIds: readonly string[];
  /** Every set of them in the order it is done; left out, round by round. */
  setIds?: readonly string[];
  /** Keep the rests as they are (an editor that already set them). */
  keepRests?: boolean;
}

/**
 * The plan with these exercises as one superset, standing where the first of them stood. An exercise
 * that was in the group and isn't named leaves it; one that was in another group leaves that one.
 */
export function withSuperset<E extends WorkoutExercise>(plan: readonly E[], { id, instanceIds, setIds, keepRests }: SupersetOf): E[] {
  let exercises: readonly E[] = plan;
  // Whoever leaves a superset for this, or this one for none, takes its rest along.
  if (!keepRests) for (const e of plan) if (e.supersetId && (e.supersetId === id) !== instanceIds.includes(e.id)) exercises = takenOut(exercises, e.id);
  const named = instanceIds.map((x) => {
    const e = exercises.find((y) => y.id === x);
    if (!e) throw new Error(`No exercise with instance id ${x}`);
    return e;
  });
  const sets = new Map(named.flatMap((e) => e.sets.map((s) => [s.id, s] as const)));
  const order = setIds ? setIds.map((x) => sets.get(x)!) : roundOrder(named);
  const place = placed(order);
  let members = named.map((e) => edited(e, id, (s) => ({ ...s, turn: place.get(s.id)! })));
  if (!keepRests) {
    const rest = withRoundRests(blocksOf(members)[0]!.turns);
    members = members.map((e) => edited(e, id, (s) => ({ ...s, restSec: rest.get(s.id)! })));
  }
  const isNamed = new Set(instanceIds);
  const first = exercises.findIndex((e) => isNamed.has(e.id));
  const rest = (list: readonly E[]) => list.filter((e) => !isNamed.has(e.id)).map((e) => (e.supersetId === id ? alone(e) : e));
  return tidySupersets([...rest(exercises.slice(0, first)), ...members, ...rest(exercises.slice(first))]);
}

/** The plan with this exercise's superset split up: each exercise by itself, resting after every set as the rounds did (unless the rests are kept as they are). */
export function withoutSuperset<E extends WorkoutExercise>(exercises: readonly E[], instanceId: string, keepRests = false): E[] {
  const b = blockOf(exercises, instanceId);
  if (!b?.superset) return [...exercises];
  const longest = longestRest(b);
  return exercises.map((e) => (e.supersetId === b.key ? edited(e, null, (s) => ({ ...s, turn: null, restSec: keepRests ? s.restSec : longest })) : e));
}

const longestRest = (b: Block) => Math.max(0, ...b.turns.map((x) => x.set.restSec ?? 0)) || null;

/**
 * The plan with an exercise taken out of its superset, by itself again: it rests after every set as the
 * rounds did, and the rounds that are left still end in their rest.
 */
export function takenOut<E extends WorkoutExercise>(exercises: readonly E[], instanceId: string): E[] {
  const b = blockOf(exercises, instanceId);
  if (!b?.superset) return [...exercises];
  if (b.exercises.length === 2) return withoutSuperset(exercises, instanceId);
  const longest = longestRest(b);
  const members = b.exercises.filter((e) => e.id !== instanceId).map((e) => edited(e, b.key, (s) => ({ ...s, restSec: longest })));
  const rest = withRoundRests(blocksOf(members)[0]!.turns);
  const by = new Map(members.map((e) => [e.id, edited(e, b.key, (s) => ({ ...s, restSec: rest.get(s.id)! }))]));
  return tidySupersets(exercises.map((e) => (e.id === instanceId ? edited(e, null, (s) => ({ ...s, turn: null, restSec: longest })) : (by.get(e.id) ?? e))));
}

/** The plan without an exercise; its superset closes up. */
export const withoutExercise = <E extends WorkoutExercise>(exercises: readonly E[], instanceId: string): E[] =>
  takenOut(exercises, instanceId).filter((e) => e.id !== instanceId);

/**
 * Makes a plan's supersets whole after any change to its exercises or sets: a group stands together, a
 * group of one is an exercise by itself, and a set without a place goes after the set before it in its
 * own exercise (a new last set: at the end of the superset).
 */
export function tidySupersets<E extends WorkoutExercise>(exercises: readonly E[]): E[] {
  return blocksOfLoose(exercises).flatMap((members) => {
    if (members.length < 2) return members.map(alone);
    const turns = new Map(members.flatMap((e) => e.sets.flatMap((s) => (s.turn ? [[s.id, s.turn] as const] : []))));
    const missing = members.some((e) => e.sets.some((s) => !s.turn));
    if (!missing) return members;
    // A new superset, or an exercise that just joined one: round by round.
    if (members.some((e) => e.sets.length && e.sets.every((s) => !s.turn))) {
      const place = placed(roundOrder(members));
      return members.map((e) => edited(e, e.supersetId, (s) => ({ ...s, turn: place.get(s.id)! })));
    }
    for (const e of members)
      e.sets.forEach((s, i) => {
        if (turns.has(s.id)) return;
        const all = [...turns.values()].sort();
        const before = i < e.sets.length - 1 && i > 0 ? turns.get(e.sets[i - 1]!.id)! : i === 0 && e.sets.length > 1 ? null : all.at(-1)!;
        const next = all.find((p) => before === null || p > before) ?? null;
        turns.set(s.id, keyBetween(before, next));
      });
    return members.map((e) => edited(e, e.supersetId, (s) => ({ ...s, turn: turns.get(s.id)! })));
  });
}

/** Members of each group together, at the first one's place; singles by themselves. */
function blocksOfLoose<E extends WorkoutExercise>(exercises: readonly E[]): E[][] {
  const out: E[][] = [];
  const at = new Map<string, E[]>();
  for (const e of exercises) {
    const group = e.supersetId ? at.get(e.supersetId) : undefined;
    if (group) {
      group.push(e);
      continue;
    }
    const made = [e];
    if (e.supersetId) at.set(e.supersetId, made);
    out.push(made);
  }
  return out;
}

/** The plan with a block moved to another place among the blocks. */
export function withBlockMoved<E extends WorkoutExercise>(exercises: readonly E[], instanceId: string, toIndex: number): E[] {
  const list = blocksOfLoose(exercises);
  const from = list.findIndex((b) => b.some((e) => e.id === instanceId));
  if (from < 0) return [...exercises];
  const [moved] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, moved!);
  return list.flat();
}
