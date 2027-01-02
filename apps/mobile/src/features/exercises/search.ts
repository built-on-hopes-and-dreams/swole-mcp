import {
  TraitTable,
  answers,
  compareInstants,
  createSearchReader,
  createTextIndex,
  muscleGroupShares,
  nameness,
  nearOf,
  rankWeightsSchema,
  readAsked,
  scoreOf,
  textWords,
  titlesHash,
  taken,
  unpackTraits,
  type Asked,
  type CategoryId,
  type EquipmentId,
  type Evidence,
  type MovementPatternId,
  type MuscleGroupId,
  type RankWeights,
  type SearchReader,
  type SearchReaderModel,
  type TextIndex,
} from '@swole/shared';
import { z } from 'zod';
import type { LibraryExercise } from './library';

/**
 * Exercise search (ADR 0118). Two things answer it, on the phone, offline and from the first start. What lifters call each
 * exercise was written ahead of time by a large language model that read the whole library (`catalog-searches.json`): what is typed
 * is compared with that by its letters, so slips and half a name still find it. And a small network that learned from searches such a
 * model wrote (`search-reader.json`) reads what is wanted and what is to be left out, in a word or a whole sentence, which is
 * compared with what that model judged each exercise to be. No word is known to this file, and the numbers it ranks with are
 * fitted on labelled searches, not set by hand.
 */
export const librarySearchesSchema = z.object({
  weights: rankWeightsSchema,
  /** `of`: the names it was written for. `use`: how commonly lifters do it. `has`: what it is, beyond the library's own columns (packTraits). */
  rows: z.record(z.string(), z.object({ of: z.string().length(8), names: z.array(z.string().min(1)).max(12), use: z.number().int().min(1).max(5), has: z.string() })),
});
export type LibrarySearches = z.infer<typeof librarySearchesSchema>;
let shipped: LibrarySearches | undefined;
/** Its shape is checked before a release (`catalog:check`), not on every phone. */
export function librarySearches(): LibrarySearches {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (shipped ??= require('./catalog-searches.json') as LibrarySearches);
}
let reader: SearchReader | undefined;
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const searchReader = (): SearchReader => (reader ??= createSearchReader(require('./search-reader.json') as SearchReaderModel));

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
  'hip-flexors': ['glutes'],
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
/** A muscle filter keeps an exercise when that group does at least this share of its work. */
const MUSCLE_COUNTS = 0.2;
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

const written = (e: LibraryExercise, s: LibrarySearches) => {
  const row = s.rows[e.id];
  return row?.of === titlesHash(e) ? row : undefined;
};
/**
 * How far a muscle counts by its share alone (0) or by its place among the exercise's own muscles (1): a bench press
 * is a chest exercise though it is also triceps and shoulders, and a fly is no more of one for training little else.
 * Picked from 0, .5, .65, .8 and 1 by how the searches with known answers came out (`search:fit`).
 */
const MAIN = 0.65;

/** Everything an exercise goes by: its name, its other names, and the searches written for it. */
export const titlesOf = (e: LibraryExercise, s: LibrarySearches = librarySearches()): string[] => [e.name, ...e.aliases, ...(written(e, s)?.names ?? [])];

/** What an exercise is: what the library's own columns say, and what it was judged to be; your own, or one newer than this app, as the reader takes its name. */
function* traitsOf(e: LibraryExercise, s: LibrarySearches, r: SearchReader): Generator<readonly [number, number]> {
  const at = placeOf(r);
  const own = new Map<number, number>();
  const is = (id: string, has = 1) => {
    const t = at.get(id);
    if (t !== undefined) own.set(t, has);
  };
  const shares = [...groupsOf(e)];
  const most = Math.max(...shares.map(([, x]) => x));
  for (const [g, share] of shares) is(`muscle:${g}`, share / most ** MAIN);
  for (const q of e.equipment) is(`equipment:${q}`);
  for (const c of e.categories) is(`category:${c}`);
  is(`pattern:${e.movementPattern}`);
  yield* own;
  const row = written(e, s);
  if (row) for (const t of unpackTraits(row.has)) yield [t, 1];
  else for (const [t, p] of taken(r, e.name)) if (!r.traits[t]!.includes(':')) yield [t, p];
}
const places = new WeakMap<SearchReader, ReadonlyMap<string, number>>();
function placeOf(r: SearchReader): ReadonlyMap<string, number> {
  let m = places.get(r);
  if (!m) places.set(r, (m = new Map(r.traits.map((t, i) => [t, i]))));
  return m;
}

interface Kit {
  index: TextIndex;
  traits: TraitTable;
  /** How commonly lifters do each, 0 to 1; squared, so that what everybody does stands out from what many do. */
  use: Float32Array;
}
const kits = new WeakMap<readonly LibraryExercise[], WeakMap<LibrarySearches['rows'], Kit>>();
/** What a search needs of the library, made once for each state of it. */
function kitOf(items: readonly LibraryExercise[], s: LibrarySearches, r: SearchReader): Kit {
  let made = kits.get(items);
  if (!made) kits.set(items, (made = new WeakMap()));
  let kit = made.get(s.rows);
  if (!kit) made.set(s.rows, (kit = { index: createTextIndex(items.map((e) => titlesOf(e, s))), traits: new TraitTable(items.length, (i) => traitsOf(items[i]!, s, r)), use: Float32Array.from(items, (e) => ((written(e, s)?.use ?? 0) / 5) ** 2) }));
  return kit;
}
/** Gets the library ready before anyone types, in parts, so the first letter doesn't wait for all of it. */
export function readySearch(items: readonly LibraryExercise[]): (ms: number) => boolean {
  let kit: Kit | undefined;
  let own: string[] | undefined;
  return (ms) => {
    if (kit) return kit.index.grow(ms);
    // The reader in one part, then what nobody judged, a name at a time, then the library.
    if (!reader) searchReader();
    else if (!own) own = items.filter((e) => !written(e, librarySearches())).map((e) => e.name);
    else if (own.length) for (const until = performance.now() + ms; own.length && performance.now() < until; ) taken(reader, own.pop()!);
    else kit = kitOf(items, librarySearches(), reader);
    return false;
  };
}

/** What a search says and how each exercise stands to it; the weights come after, so they can be fitted on it (scripts/search/fit.ts). */
export interface Weighed {
  asked: Asked;
  /** Likeness of the best title. */
  best: number;
  of(at: number): Evidence;
  whole(at: number): boolean;
  /** 2: what was typed is just its name; 1: just another thing it is called. */
  just(at: number): 0 | 1 | 2;
}
export function weigh(items: readonly LibraryExercise[], query: string, w: Pick<RankWeights, 'typed' | 'many'>, s: LibrarySearches = librarySearches(), r: SearchReader = searchReader()): Weighed {
  const { index, traits, use } = kitOf(items, s, r);
  const asked = readAsked(r, query);
  const typed = index.find(query, w);
  const wanted = asked.wanted === query ? typed : index.find(asked.wanted, w);
  const left = asked.left ? index.find(asked.left, w, false) : null;
  // Each muscle that is more likely wanted than not.
  const fit = traits.either(asked.want, [...asked.want.keys()].filter((t) => asked.want[t]! >= 0.5 && r.traits[t]!.startsWith('muscle:')), w);
  const against = traits.against(asked.not);
  return {
    asked,
    best: Math.max(typed.match.reduce((a, b) => Math.max(a, b), 0), wanted.match.reduce((a, b) => Math.max(a, b), 0)),
    of: (i) => ({ typed: typed.match[i]!, wanted: wanted.match[i]!, left: left ? left.match[i]! : 0, own: typed.title[i] === 0, fit: fit[i]!, against: against[i]!, use: use[i]!, source: 0 }),
    whole: (i) => typed.whole[i] === 1,
    just: (i) => (typed.match[i] === 1 ? (typed.title[i] === 0 ? 2 : 1) : 0),
  };
}

/**
 * The exercises `query` asks for among those the filters leave, best first. Just its name comes before all else. For a name,
 * what you do or starred comes first among equals; for anything else (a muscle, "easy on the knees") first among what is listed.
 */
export const searchExercises = (items: readonly LibraryExercise[], query: string, filters: ExerciseFilters, ctx: SearchContext, searches: LibrarySearches = librarySearches()): LibraryExercise[] =>
  rankExercises(items, weigh(items, query, searches.weights, searches), filters, ctx, searches.weights);
export function rankExercises(items: readonly LibraryExercise[], x: Weighed, filters: ExerciseFilters, ctx: SearchContext, weights: RankWeights): LibraryExercise[] {
  if (!x.asked.words.length) return [];
  const name = nameness(x.asked, x.best, weights);
  const alone = { ...ctx, mode: 'browse' as const };
  const found: Found[] = [];
  let named = false;
  // The best there is, filtered out or not: what is left must still answer, not only be the least far off.
  let top = 0;
  for (const [i, e] of items.entries()) {
    if (e.deleted) continue;
    const yours = contextBoost(e, alone);
    // What you do or made counts as much as what every lifter does.
    const seen = e.custom || yours > 0 ? { ...x.of(i), use: 1 } : x.of(i);
    const all = x.whole(i);
    // Nobody could teach the reader the names you make up: how alike yours is says by itself that it was named.
    const score = scoreOf(seen, e.custom ? Math.max(name, seen.typed) : name, weights);
    top = Math.max(top, score);
    if (!passes(e, filters, ctx)) continue;
    named ||= all && seen.own;
    found.push({ e, score, just: x.just(i), all, yours: yours + (e.custom ? 1 : 0), use: seen.use });
  }
  const sure = answers(x.asked, x.best, weights);
  // "my workout": it wants something and doesn't say what, so it asks for everything. "hello" wants nothing.
  if (!sure && !named && x.asked.name < 0.5 && x.asked.says.includes(1)) return allExercises(items, filters, ctx);
  const close = sure ? nearOf(name, weights) * top : Infinity;
  // Read as a description, not as a name, whatever titles share its words ("biceps").
  const yoursFirst = x.asked.name < 0.5;
  const listed = found.filter((f) => f.all || f.score >= close);
  return listed.sort((a, b) => b.just - a.just || (yoursFirst ? b.yours - a.yours : 0) || better(a, b)).map((f) => f.e);
}
interface Found {
  e: LibraryExercise;
  score: number;
  /** What was typed is just its name (2) or another thing it is called (1): these come first. */
  just: 0 | 1 | 2;
  /** One of its titles has all of what was typed. */
  all: boolean;
  /** How much you do it, over 1 for one you made. */
  yours: number;
  use: number;
}
const better = (a: Found, b: Found) => b.score - a.score || b.yours - a.yours || b.use - a.use || a.e.name.localeCompare(b.e.name);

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
    // A second value of a kind widens what its first one left, so a kind that is filtered by offers none.
    .filter((x) => x.n > 1 && x.n < found.length && !(x.by.kind === 'equipment' ? f.equipment : f.muscles).length)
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
