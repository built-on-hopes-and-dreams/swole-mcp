/**
 * Supersets (ADR 0070): exercises of one plan (a workout or a template) done together. The exercises
 * share a `supersetId`, and every set of theirs has a place among all the group's sets (`turn`), so the
 * order is the lifter's own: A B A B, or A A B, whatever they chose. Everything that walks a plan in
 * the order it is trained (the cards, auto-advance, "Next: …") walks its blocks.
 */
import { byPosition, freshKeys, keyBetween } from './db/positions.ts';
import type { SetTypeId } from './set-types.ts';
import type { WorkoutExercise, WorkoutSet } from './workout.ts';

/** Exercises one superset may hold: as many as there are colours to tell them apart (theme `colors.superset`). */
export const SUPERSET_MAX = 6;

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

/** The sets a superset's rounds end with: the ones a rest belongs after. */
export const roundEnds = (turns: readonly Turn[]): WorkoutSet[] => turns.filter((x, i) => !straightOn(x, turns[i + 1])).map((x) => x.set);

/** An exercise's sets put into a superset's order: its nth round goes in the superset's nth, the ones past its last at the end. */
function joined(turns: readonly Turn[], e: Pick<WorkoutExercise, 'sets'>): WorkoutSet[] {
  const parts: Turn[][] = [];
  turns.forEach((x, i) => {
    if (i === 0 || !straightOn(turns[i - 1]!, x)) parts.push([]);
    parts.at(-1)!.push(x);
  });
  const all = (type: SetTypeId) => (part: Turn[]) => part.every((x) => x.set.type === type);
  const lead = parts.findIndex((p) => !all('warmup')(p));
  const from = lead < 0 ? parts.length : lead;
  let to = parts.length;
  while (to > from && all('cooldown')(parts[to - 1]!)) to--;
  const own = rounds(e.sets);
  const sets = (list: Turn[][]) => list.flat().map((x) => x.set);
  return [
    ...sets(parts.slice(0, from)),
    ...own.before,
    ...parts.slice(from, to).flatMap((p, n) => [...p.map((x) => x.set), ...(own.rounds[n] ?? [])]),
    ...own.rounds.slice(to - from).flat(),
    ...sets(parts.slice(to)),
    ...own.after,
  ];
}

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

/** The order a superset already has, whoever left taken out and whoever joined at its end added; round by round for a new one, or one whose exercises changed places. */
function orderKept(exercises: readonly WorkoutExercise[], id: string, named: readonly WorkoutExercise[]): WorkoutSet[] {
  const was = blocksOf(exercises).find((b) => b.superset && b.key === id);
  const stay = was?.exercises.filter((e) => named.some((x) => x.id === e.id)) ?? [];
  if (stay.length < 2 || stay.some((e, i) => named[i]!.id !== e.id)) return roundOrder(named);
  let turns = was!.turns.filter((x) => stay.some((e) => e.id === x.exercise.id)).map((x): Turn => ({ ...x, member: stay.findIndex((e) => e.id === x.exercise.id) }));
  named.slice(stay.length).forEach((e, n) => {
    const at = new Map([...turns.map((x) => [x.set.id, x] as const), ...e.sets.map((set, index): [string, Turn] => [set.id, { exercise: e, member: stay.length + n, set, index }])]);
    turns = joined(turns, e).map((s) => at.get(s.id)!);
  });
  return turns.map((x) => x.set);
}

export interface SupersetOf {
  id: string;
  /** Its exercises, in order: two or more. */
  instanceIds: readonly string[];
  /** Every set of them in the order it is done; left out: the order it has, with who joins added round by round. */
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
  const order = setIds ? setIds.map((x) => sets.get(x)!) : orderKept(exercises, id, named);
  const place = placed(order);
  // An exercise's own sets stand in the order they are done, so its first set is always number 1.
  const inOrder = (e: E): E => ({ ...e, sets: [...e.sets].sort((a, b) => byPosition({ position: a.turn!, id: a.id }, { position: b.turn!, id: b.id })) });
  let members = named.map((e) => inOrder(edited(e, id, (s) => ({ ...s, turn: place.get(s.id)! }))));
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
 * The plan with one more round of an exercise's superset: each of its exercises does its last round again
 * (a left and right pair, a set with its drop sets), before any cool-down, and the rest comes after the round.
 */
export function withRoundAdded<E extends WorkoutExercise>(exercises: readonly E[], instanceId: string, uuid: () => string): E[] {
  const b = blockOf(exercises, instanceId);
  if (!b?.superset) return [...exercises];
  const easing = b.turns.length - [...b.turns].reverse().findIndex((x) => x.set.type !== 'cooldown');
  const cut = easing > b.turns.length ? 0 : easing;
  const added = new Map(
    b.exercises.map((e) => {
      const again = rounds(e.sets).rounds.at(-1) ?? [{ type: 'main' as const, values: e.sets.at(-1)?.values ?? {} }];
      return [e.id, again.map((s): WorkoutSet => ({ id: uuid(), type: s.type, values: { ...s.values }, restSec: null, note: '', doneAt: null, templateSetId: null, turn: null }))] as const;
    }),
  );
  const round = [...added.values()].flat();
  round.at(-1)!.restSec = longestRest(b);
  const order = [...b.turns.slice(0, cut).map((x) => x.set.id), ...round.map((s) => s.id), ...b.turns.slice(cut).map((x) => x.set.id)];
  // The round before may have led straight into a cool-down: now it ends in a rest as well.
  const last = cut < b.turns.length ? b.turns[cut - 1] : undefined;
  const ends = last && last.set.restSec === null && !straightOn(last, { member: 0, set: round[0]! }) ? last.set.id : null;
  const plan = exercises.map((e) =>
    added.has(e.id) ? { ...e, sets: [...e.sets.map((s) => (s.id === ends ? { ...s, restSec: longestRest(b) } : s)), ...added.get(e.id)!] } : e,
  );
  return withSuperset(plan, { id: b.key, instanceIds: b.exercises.map((e) => e.id), setIds: order, keepRests: true });
}

/** The plan without a set. Where a superset's round ended with it, the set before it ends the round now, and takes its rest. */
export function withoutSet<E extends WorkoutExercise>(exercises: readonly E[], setId: string): E[] {
  const b = blocksOf(exercises).find((x) => x.turns.some((y) => y.set.id === setId));
  const at = b?.superset ? b.turns.findIndex((x) => x.set.id === setId) : 0;
  const before = at > 0 ? b!.turns[at - 1]!.set : null;
  const rest = at > 0 ? b!.turns[at]!.set.restSec : null;
  return exercises.map((e) =>
    e.sets.some((s) => s.id === setId || s.id === before?.id)
      ? { ...e, sets: e.sets.filter((s) => s.id !== setId).map((s) => (s.id === before?.id && s.restSec === null && rest !== null ? { ...s, restSec: rest } : s)) }
      : e,
  );
}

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
