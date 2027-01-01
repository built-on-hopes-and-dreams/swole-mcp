import {
  askKey,
  asksForAll,
  compareInstants,
  createTextIndex,
  factFit,
  muscleGroupShares,
  otherWays,
  readFacts,
  sameWork,
  MUSCLE_COUNTS,
  textWords,
  titlesHash,
  type CategoryId,
  type EquipmentId,
  type LibrarySearches,
  type MovementPatternId,
  type MuscleGroupId,
  type TextIndex,
} from '@swole/shared';
import type { LibraryExercise } from './library';

/**
 * Exercise search (ADR 0118). What lifters mean by what they type was worked out ahead of time: a large language model read the
 * whole library and wrote how people search for each exercise, and that ships with the app (`catalog-searches.json`, made by
 * scripts/catalog/searches.ts). So a search is only a comparison of texts here: it answers every keystroke, offline, from the
 * first start. No word is known to this file, and the numbers it ranks with are fitted on labelled searches, not set by hand.
 */
let shipped: LibrarySearches | undefined;
/** Its shape is checked before a release (`catalog:check`), not on every phone. */
export function librarySearches(): LibrarySearches {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (shipped ??= require('./catalog-searches.json') as LibrarySearches);
}

/** What the user tapped: every part must hold. */
export interface ExerciseFilters {
  categories: readonly CategoryId[];
  equipment: readonly EquipmentId[];
  muscles: readonly MuscleGroupId[];
  patterns: readonly MovementPatternId[];
  favorites: boolean;
  mine: boolean;
}
export const NO_FILTERS: ExerciseFilters = { categories: [], equipment: [], muscles: [], patterns: [], favorites: false, mine: false };
export const hasFilters = (f: ExerciseFilters) => f.favorites || f.mine || f.categories.length + f.equipment.length + f.muscles.length + f.patterns.length > 0;

/** Where the search box is: adding to a workout or template, replacing one of its exercises, or the Library. */
export type SearchMode = 'add' | 'replace' | 'browse';

/** What this workout (or template) already holds, for "show trained muscles less, offer what complements them". */
export interface SessionContext {
  /** Sets per muscle group, each set counted by the group's share of the exercise. */
  load: ReadonlyMap<MuscleGroupId, number>;
  equipment: ReadonlySet<EquipmentId>;
  exerciseIds: ReadonlySet<string>;
}
export const NO_SESSION: SessionContext = { load: new Map(), equipment: new Set(), exerciseIds: new Set() };

export interface SearchContext {
  mode: SearchMode;
  favorites: ReadonlySet<string>;
  /** Sessions per exercise (from its stats). */
  sessions: ReadonlyMap<string, number>;
  /** When each exercise was last done (ISO), from its stats. */
  lastDone: ReadonlyMap<string, string>;
  /** Replacing this exercise: similar ones come first. */
  replacing?: LibraryExercise;
  session: SessionContext;
  /** Epoch ms, for how recent "last done" is. */
  now: number;
}

/**
 * A single-value picker shows only the first value of a kind; choosing in it replaces that one and
 * keeps the others (added from suggestions, shown as their own chips). Clearing it drops the first.
 */
export function firstOf<T>(list: readonly T[], v: T | null): T[] {
  const rest = list.slice(1).filter((x) => x !== v);
  return v === null ? rest : [v, ...rest];
}

// ── what this workout holds ───────────────────────────────────────────────────

/**
 * Muscles that complement each other: the opposite side of a joint, or of a push and a pull.
 * Search offers these when the workout has trained their partner and not them.
 */
export const COMPLEMENTARY_MUSCLES: Readonly<Partial<Record<MuscleGroupId, readonly MuscleGroupId[]>>> = {
  chest: ['upper-back', 'lats'],
  'upper-back': ['chest'],
  lats: ['chest', 'shoulders'],
  shoulders: ['lats'],
  biceps: ['triceps'],
  triceps: ['biceps'],
  quads: ['hamstrings'],
  hamstrings: ['quads'],
  abs: ['lower-back'],
  'lower-back': ['abs'],
  abductors: ['adductors'],
  adductors: ['abductors'],
  calves: ['shin'],
  shin: ['calves'],
};

/** The session context from the exercises in the workout or template, with how many sets each has. */
export function sessionContext(planned: readonly { exercise: LibraryExercise; sets: number }[]): SessionContext {
  const load = new Map<MuscleGroupId, number>();
  const equipment = new Set<EquipmentId>();
  const exerciseIds = new Set<string>();
  for (const { exercise, sets } of planned) {
    exerciseIds.add(exercise.id);
    for (const q of exercise.equipment) equipment.add(q);
    for (const [g, share] of groupsOf(exercise)) load.set(g, (load.get(g) ?? 0) + share * Math.max(1, sets));
  }
  return { load, equipment, exerciseIds };
}

const groups = new WeakMap<LibraryExercise, ReadonlyMap<MuscleGroupId, number>>();
/** The share of the work each muscle group does. */
function groupsOf(e: LibraryExercise): ReadonlyMap<MuscleGroupId, number> {
  let g = groups.get(e);
  if (!g) groups.set(e, (g = muscleGroupShares(e.muscles)));
  return g;
}
const groupShare = (d: ReadonlyMap<MuscleGroupId, number>, groups: readonly MuscleGroupId[]) => groups.reduce((s, g) => s + (d.get(g) ?? 0), 0);

function passes(e: LibraryExercise, f: ExerciseFilters, ctx: SearchContext): boolean {
  if (e.deleted || e.id === ctx.replacing?.id || (f.mine && !e.custom)) return false;
  if (f.favorites && !ctx.favorites.has(e.id)) return false;
  if (f.categories.length && !f.categories.some((c) => e.categories.includes(c))) return false;
  if (f.equipment.length && !f.equipment.some((q) => e.equipment.includes(q))) return false;
  if (f.patterns.length && !f.patterns.includes(e.movementPattern)) return false;
  // A muscle filter keeps exercises where that group does a real part of the work.
  if (f.muscles.length && groupShare(groupsOf(e), f.muscles) < MUSCLE_COUNTS) return false;
  return true;
}

// ── searching ─────────────────────────────────────────────────────────────────

/**
 * Everything an exercise goes by: its name, its other names, and the searches written for it. One that none were written for
 * (your own, or newer than this app) goes by its names, and by those names with the words the library taught stand for each other.
 */
export function titlesOf(e: LibraryExercise, s: LibrarySearches = librarySearches()): string[] {
  const row = s.rows[e.id];
  const names = [e.name, ...e.aliases];
  return row && row.of === titlesHash(e) ? [...names, ...row.names] : [...names, ...names.flatMap((n) => otherWays(n, s.same))];
}

const indexes = new WeakMap<readonly LibraryExercise[], WeakMap<LibrarySearches['rows'], TextIndex>>();
/** The library's index, made once for each state of the library. */
export function indexOf(items: readonly LibraryExercise[], s: LibrarySearches = librarySearches()): TextIndex {
  let made = indexes.get(items);
  if (!made) indexes.set(items, (made = new WeakMap()));
  let index = made.get(s.rows);
  if (!index) made.set(s.rows, (index = createTextIndex(items.map((e) => titlesOf(e, s)))));
  return index;
}

/**
 * The exercises `query` asks for among those the filters leave, best first: how alike it is to what an exercise goes by, its
 * own name before the others. What you do or starred comes first among equals, then what most lifters do.
 */
export function searchExercises(items: readonly LibraryExercise[], query: string, filters: ExerciseFilters, ctx: SearchContext, searches: LibrarySearches = librarySearches()): LibraryExercise[] {
  const { rows, weights, facts } = searches;
  const alone = { ...ctx, mode: 'browse' as const };
  const known = (e: LibraryExercise) => {
    const yours = contextBoost(e, alone);
    // What you do or made counts as much as what every lifter does.
    return { yours, use: e.custom || yours > 0 ? 5 : (rows[e.id]?.use ?? 0) };
  };
  const found: Found[] = [];
  for (const [at, m] of indexOf(items, searches).find(query, weights)) {
    const e = items[at]!;
    if (!passes(e, filters, ctx)) continue;
    const { yours, use } = known(e);
    const score = m.match + (m.title === 0 ? weights.name : 0) + (weights.use * use) / 5;
    found.push({ e, score, just: m.match === 1 ? (m.title === 0 ? 2 : 1) : 0, all: m.whole, named: m.whole && m.title === 0, yours, use });
  }
  // It asks for a muscle, gear, a type or a movement: what is that, and what has those words in its name. What you do and made
  // comes first, then what the model put first for it.
  const asked = readFacts(query, facts) ?? (found.some((x) => x.all) ? null : readFacts(query, facts, true));
  // "workout" asks for everything; "in" is the beginning of a name.
  if (!asked && asksForAll(query, facts) && !found.some((x) => x.named)) return allExercises(items, filters, ctx);
  if (asked) {
    const typed = textWords(query);
    const first = asked.map((any) => facts.first[askKey(any)] ?? []);
    const place = (id: string) => Math.min(...first.map((ids) => (ids.includes(id) ? ids.indexOf(id) : Infinity)));
    const just = new Map(found.flatMap((x) => (x.just ? [[x.e.id, x.just] as const] : [])));
    const are = items.flatMap((e) => {
      if (!passes(e, filters, ctx)) return [];
      const fit = factFit(e, asked);
      const named = wordsOf(e).some((ws) => typed.every((t, i) => ws.some((w) => (i === typed.length - 1 ? w.startsWith(t) : w === t))));
      // Two words or more that stand in a name are that name being typed ("cable lift").
      const called = just.has(e.id) ? 1 + just.get(e.id)! : named && typed.length > 1 ? 1 : 0;
      return fit > 0 || named || called ? [{ e, called, place: place(e.id), fit, ...known(e) }] : [];
    });
    if (are.length) return are.sort((a, b) => b.called - a.called || b.yours - a.yours || Number(b.e.custom) - Number(a.e.custom) || (a.place === b.place ? 0 : a.place - b.place) || b.use - a.use || b.fit - a.fit || a.e.name.localeCompare(b.e.name)).map((x) => x.e);
  }
  const first = found.sort(better)[0];
  if (!first) return [];
  // The others, by how alike they are to what was typed and to the first: a lift for the same work may be written less alike.
  const close = weights.near * first.score;
  for (const x of found) x.score += weights.alike * sameWork(x.e, first.e);
  return found
    .filter((x) => x.all || x.score >= close)
    .sort(better)
    .map((x) => x.e);
}
const words = new WeakMap<LibraryExercise, string[][]>();
/** The words of its name and of each alias. */
function wordsOf(e: LibraryExercise): string[][] {
  let w = words.get(e);
  if (!w) words.set(e, (w = [e.name, ...e.aliases].map(textWords)));
  return w;
}
interface Found {
  e: LibraryExercise;
  score: number;
  /** What was typed is just its name (2) or another thing it is called (1): these come first. */
  just: 0 | 1 | 2;
  /** One of its titles has all of what was typed. */
  all: boolean;
  /** Its own name has. */
  named: boolean;
  yours: number;
  use: number;
}
const better = (a: Found, b: Found) => b.just - a.just || b.score - a.score || b.yours - a.yours || b.use - a.use || a.e.name.localeCompare(b.e.name);

/** Every exercise the filters leave, A to Z. */
export const allExercises = (items: readonly LibraryExercise[], filters: ExerciseFilters, ctx: SearchContext): LibraryExercise[] =>
  items.filter((e) => passes(e, filters, ctx)).sort((a, b) => a.name.localeCompare(b.name));

// ── narrowing what was found ──────────────────────────────────────────────────

/** A filter that would split what was found. */
export type Narrowing = { kind: 'equipment'; id: EquipmentId } | { kind: 'muscle'; id: MuscleGroupId };
/** The gear and main muscles that some of the finds have and some don't, the commonest first: read off the finds, never guessed from the words. */
export function narrowings(found: readonly LibraryExercise[], f: ExerciseFilters): Narrowing[] {
  const n = new Map<string, { by: Narrowing; n: number }>();
  const note = (by: Narrowing) => {
    const k = `${by.kind}:${by.id}`;
    const at = n.get(k);
    if (at) at.n++;
    else n.set(k, { by, n: 1 });
  };
  for (const e of found) {
    for (const id of e.equipment) note({ kind: 'equipment', id });
    const main = [...groupsOf(e)].sort((a, b) => b[1] - a[1])[0];
    if (main) note({ kind: 'muscle', id: main[0] });
  }
  return [...n.values()]
    .filter((x) => x.n > 1 && x.n < found.length && !(x.by.kind === 'equipment' ? f.equipment : (f.muscles as readonly string[])).includes(x.by.id as never))
    .sort((a, b) => b.n - a.n)
    .map((x) => x.by);
}
export const narrow = (f: ExerciseFilters, by: Narrowing): ExerciseFilters =>
  by.kind === 'equipment' ? { ...f, equipment: [...f.equipment, by.id] } : { ...f, muscles: [...f.muscles, by.id] };

// ── what fits you and the workout ─────────────────────────────────────────────

/** A session this many days old counts half as much as one today (as in swole-gpt's suggestions). */
const RECENT_HALF_LIFE_DAYS = 30;
/** Share-weighted sets of one muscle group that count as fully trained this session (as in swole-gpt's suggestions). */
const HEAVY_SESSION_SETS = 10;

/** Favourites, how often and how recently, what is being replaced, and this workout. */
function contextBoost(e: LibraryExercise, ctx: SearchContext): number {
  let b = 0;
  if (ctx.favorites.has(e.id)) b += 0.1;
  const n = ctx.sessions.get(e.id) ?? 0;
  if (n > 0) b += Math.min(0.15, 0.04 * Math.log2(1 + n));
  const last = ctx.lastDone.get(e.id);
  if (last) {
    const days = Math.max(0, (ctx.now - Date.parse(last)) / 86_400_000);
    b += 0.1 * 0.5 ** (days / RECENT_HALF_LIFE_DAYS);
  }
  const r = ctx.replacing;
  if (ctx.mode === 'replace' && r && r.id !== e.id) {
    if (r.movementPattern !== 'other' && r.movementPattern === e.movementPattern) b += 0.35;
    const rg = [...groupsOf(r)].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (rg) b += 0.25 * (groupsOf(e).get(rg) ?? 0);
  }
  if (ctx.mode === 'add') b += sessionFit(e, ctx.session);
  return b;
}

/**
 * Adding to a workout: muscles it already trained are shown less, muscles that complement them and
 * aren't trained yet are offered, equipment it already uses is lifted, and what it holds sinks.
 */
function sessionFit(e: LibraryExercise, s: SessionContext): number {
  if (s.exerciseIds.size === 0) return 0;
  let trained = 0;
  let complement = 0;
  for (const [g, share] of groupsOf(e)) {
    const load = s.load.get(g) ?? 0;
    trained += share * Math.min(1, load / HEAVY_SESSION_SETS);
    if (load < 1 && complementsSession(g, s)) complement += share;
  }
  const gear = e.equipment.some((q) => s.equipment.has(q)) ? 0.1 : 0;
  const repeat = s.exerciseIds.has(e.id) ? 0.2 : 0;
  return 0.25 * complement - 0.3 * trained + gear - repeat;
}
function complementsSession(g: MuscleGroupId, s: SessionContext): boolean {
  for (const [trained, load] of s.load) if (load >= 1 && COMPLEMENTARY_MUSCLES[trained]?.includes(g)) return true;
  return false;
}

interface Scored {
  e: LibraryExercise;
  s: number;
}
const order = (a: Scored, b: Scored) => b.s - a.s || a.e.name.localeCompare(b.e.name);

// ── the empty box ─────────────────────────────────────────────────────────────

export interface EmptyBoxSections {
  /** Adding: exercises that complement the workout. Replacing: the most similar. */
  suggested: LibraryExercise[];
  favorites: LibraryExercise[];
  recent: LibraryExercise[];
}

/**
 * What an empty search box shows above the full list: favourites, recent exercises, and (adding to a
 * workout that has something in it) suggestions that complement it. Replacing shows the most similar.
 */
export function emptyBox(items: readonly LibraryExercise[], filters: ExerciseFilters, ctx: SearchContext, limit = 6): EmptyBoxSections {
  const usable = items.filter((e) => passes(e, filters, ctx));
  let suggested: LibraryExercise[] = [];
  if (ctx.mode === 'replace' && ctx.replacing) {
    suggested = usable
      .map((e) => ({ e, s: contextBoost(e, ctx) }))
      .sort(order)
      .slice(0, 8)
      .map((x) => x.e);
  } else if (ctx.mode === 'add' && ctx.session.exerciseIds.size > 0) {
    const personal = { ...ctx, mode: 'browse' as const };
    suggested = usable
      .filter((e) => !ctx.session.exerciseIds.has(e.id))
      .map((e) => ({ e, s: sessionFit(e, ctx.session) }))
      .filter((x) => x.s > 0)
      .map((x) => ({ ...x, s: x.s + 0.5 * contextBoost(x.e, personal) }))
      .sort(order)
      .slice(0, limit)
      .map((x) => x.e);
  }
  const favorites = usable.filter((e) => ctx.favorites.has(e.id)).sort((a, b) => a.name.localeCompare(b.name));
  const recent = usable
    .filter((e) => ctx.lastDone.has(e.id))
    .sort((a, b) => compareInstants(ctx.lastDone.get(b.id)!, ctx.lastDone.get(a.id)!))
    .slice(0, limit);
  return { suggested, favorites, recent };
}

/**
 * Exercises already called `name`: the same words in any order, one or many, however they are spaced ("Pull ups" and "Pullups",
 * "Push Sled" and "Sled Push"). Used to warn before someone makes a second copy of an exercise the library already has.
 */
export function sameNamed(items: readonly LibraryExercise[], name: string, exceptId?: string): LibraryExercise[] {
  const plain = (n: string) => textWords(n).map((w) => w.replace(/(?<=..)(e?s)+$/, ''));
  const ws = plain(name);
  if (ws.length === 0) return [];
  const key = [...ws].sort().join(' ');
  const joined = ws.join('');
  return items.filter((e) => e.id !== exceptId && [e.name, ...e.aliases].some((n) => [...plain(n)].sort().join(' ') === key || plain(n).join('') === joined));
}
