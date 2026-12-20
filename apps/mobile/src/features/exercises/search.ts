import {
  MOVEMENT_PATTERNS,
  compareInstants,
  muscleGroupShares,
  type CategoryId,
  type EquipmentId,
  type MovementPatternId,
  type MuscleGroupId,
} from '@swole/shared';
import type { LibraryExercise } from './library';

/**
 * Exercise search (ADR 0027). Three layers refine the same list:
 * 1. Words (this file, every keystroke, no model): names and aliases, plus an intent dictionary that
 *    turns gym words into suggested filter chips ("db" → Dumbbell, "push" → the pressing patterns),
 *    plus what search knows about the moment (mode, this workout, your favourites and history).
 * 2. Meaning: the query's embedding against each exercise's, blended 0.75 meaning + 0.25 words with
 *    a boost for the movement pattern the query names (`meaning` in `RankInput`).
 * 3. The on-device assistant model writes a filter; it arrives as more suggested chips.
 * Filters the user taps are strict. Suggested chips only re-rank until they are tapped.
 */

export interface ExcludeFilters {
  equipment: readonly EquipmentId[];
  muscles: readonly MuscleGroupId[];
  patterns: readonly MovementPatternId[];
}
export const NO_EXCLUDES: ExcludeFilters = { equipment: [], muscles: [], patterns: [] };

/** What the user tapped: every part must hold. */
export interface ExerciseFilters {
  categories: readonly CategoryId[];
  equipment: readonly EquipmentId[];
  muscles: readonly MuscleGroupId[];
  patterns: readonly MovementPatternId[];
  /** Tapped "avoid" chips: exercises with any of these are left out. */
  exclude: ExcludeFilters;
  favorites: boolean;
  mine: boolean;
}
export const NO_FILTERS: ExerciseFilters = {
  categories: [],
  equipment: [],
  muscles: [],
  patterns: [],
  exclude: NO_EXCLUDES,
  favorites: false,
  mine: false,
};
export const hasFilters = (f: ExerciseFilters) =>
  f.favorites ||
  f.mine ||
  f.categories.length + f.equipment.length + f.muscles.length + f.patterns.length > 0 ||
  f.exclude.equipment.length + f.exclude.muscles.length + f.exclude.patterns.length > 0;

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

/** A filter the search suggests: from the words typed, or from the assistant model. Re-ranks until tapped. */
export type SuggestedChip =
  | { kind: 'muscle'; id: MuscleGroupId; avoid: boolean }
  | { kind: 'equipment'; id: EquipmentId; avoid: boolean }
  | { kind: 'category'; id: CategoryId; avoid: boolean }
  | { kind: 'pattern'; id: MovementPatternId; avoid: boolean };

export interface QueryIntent {
  muscles: MuscleGroupId[];
  equipment: EquipmentId[];
  categories: CategoryId[];
  patterns: MovementPatternId[];
  /** Words that weren't a muscle, equipment or type: matched against names. Pattern words stay here too. */
  words: string[];
  /** Every typed word except the ones a negation left out: what may match names in full. */
  named: string[];
}

/**
 * Words that start what to leave out ("squat no barbell", "curls without a machine"). Everything
 * from the first of them to the end of the query is read as what to leave out: it makes no chip
 * and matches no names, so "no barbell or dumbbell" never lists barbell or dumbbell exercises first.
 * The word layer makes no avoid chips; avoiding is the assistant's job (ADR 0027, layer 3). A
 * dictionary phrase that starts with one of them ("no equipment") is read as that phrase.
 */
const NEGATIONS = new Set(['no', 'not', 'without', 'avoid', 'except']);

export interface RankInput {
  items: readonly LibraryExercise[];
  query: string;
  filters: ExerciseFilters;
  ctx: SearchContext;
  /** Chips suggested and not tapped (words, assistant), minus the ones the user removed. */
  suggested: readonly SuggestedChip[];
  /** Layer 2: cosine of the query with each exercise's vector, by id. Absent until the meaning layer answers. */
  meaning?: ReadonlyMap<string, number>;
}

export interface ExerciseRanker {
  rank(input: RankInput): LibraryExercise[];
}

// ── reading the query ─────────────────────────────────────────────────────────

/** Lowercase, singular words: "Rows" → "row", "flies" → "fly", "presses" → "press". */
export function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(singular);
}
function singular(w: string): string {
  if (w.length <= 2 || w.endsWith('ss') || w.endsWith('us')) return w;
  // Short plurals gym people type: ups, abs, bis, lats. Short words ending in s are rarely singular.
  if (w.length === 3) return w.endsWith('s') ? w.slice(0, -1) : w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses') || w.endsWith('ches') || w.endsWith('shes') || w.endsWith('xes')) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

const MUSCLE_WORDS: Record<string, MuscleGroupId[]> = {
  chest: ['chest'], pec: ['chest'], pecs: ['chest'], boob: ['chest'],
  shoulder: ['shoulders'], delt: ['shoulders'], deltoid: ['shoulders'],
  lat: ['lats'], wing: ['lats'],
  back: ['lats', 'upper-back', 'lower-back', 'traps'], 'upper back': ['upper-back'], 'lower back': ['lower-back'], rhomboid: ['upper-back'],
  trap: ['traps'], trapezius: ['traps'],
  bicep: ['biceps'], bi: ['biceps'], tricep: ['triceps'], tri: ['triceps'],
  arm: ['biceps', 'triceps', 'forearms'], forearm: ['forearms'], grip: ['forearms'],
  ab: ['abs'], abdominal: ['abs'], core: ['abs', 'obliques'], oblique: ['obliques'], 'six pack': ['abs'],
  quad: ['quads'], quadricep: ['quads'], hamstring: ['hamstrings'], ham: ['hamstrings'], hammy: ['hamstrings'],
  glute: ['glutes'], butt: ['glutes'], booty: ['glutes'], hip: ['glutes', 'abductors', 'adductors'],
  abductor: ['abductors'], adductor: ['adductors'], 'inner thigh': ['adductors'], 'outer thigh': ['abductors'],
  leg: ['quads', 'hamstrings', 'glutes', 'calves'], thigh: ['quads', 'hamstrings'],
  calf: ['calves'], calve: ['calves'], shin: ['shin'], tibialis: ['shin'],
};
const EQUIPMENT_WORDS: Record<string, EquipmentId[]> = {
  barbell: ['barbell'], bb: ['barbell'], bar: ['barbell', 'ez-bar'],
  dumbbell: ['dumbbell'], db: ['dumbbell'], dumbell: ['dumbbell'],
  kettlebell: ['kettlebell'], kb: ['kettlebell'],
  cable: ['cable'], pulley: ['cable'],
  machine: ['machine'], smith: ['machine'],
  bodyweight: ['bodyweight'], calisthenic: ['bodyweight'], 'no equipment': ['bodyweight'], 'without equipment': ['bodyweight'], 'at home': ['bodyweight', 'bands', 'dumbbell'], home: ['bodyweight', 'bands', 'dumbbell'],
  band: ['bands'], resistance: ['bands'], 'ez bar': ['ez-bar'], ez: ['ez-bar'],
  'medicine ball': ['medicine-ball'], 'med ball': ['medicine-ball'], 'swiss ball': ['exercise-ball'], 'stability ball': ['exercise-ball'],
  'foam roller': ['foam-roller'], treadmill: ['treadmill'], bike: ['bike'], cycling: ['bike'], rower: ['rower'], rowing: ['rower'],
  elliptical: ['elliptical'], stair: ['stair-climber'], sled: ['sled'], 'jump rope': ['jump-rope'], skipping: ['jump-rope'],
  // Only phrases that name gear and nothing else: "bench" or "rope" alone are also exercise names.
  'pull up bar': ['pull-up-bar'], 'chin up bar': ['pull-up-bar'], 'dip bar': ['dip-bars'], 'dip station': ['dip-bars'],
  'trap bar': ['trap-bar'], 'hex bar': ['trap-bar'], trx: ['suspension'], suspension: ['suspension'], 'gymnastic ring': ['suspension'],
  'battle rope': ['rope'], 'battling rope': ['rope'], 'ab wheel': ['ab-wheel'], 'ab roller': ['ab-wheel'], 'dip belt': ['belt'],
  'weight plate': ['plate'], 'plyo box': ['box'],
};
const CATEGORY_WORDS: Record<string, CategoryId[]> = {
  cardio: ['cardio'], conditioning: ['cardio'], hiit: ['cardio', 'plyometrics'],
  stretch: ['stretching'], stretching: ['stretching'], mobility: ['stretching'], warmup: ['stretching'],
  plyo: ['plyometrics'], plyometric: ['plyometrics'], jump: ['plyometrics'], explosive: ['plyometrics'],
  olympic: ['olympic'], oly: ['olympic'], powerlifting: ['powerlifting'], strongman: ['strongman'],
  isometric: ['isometric'], hold: ['isometric'], static: ['isometric'],
  compound: ['compound'], isolation: ['isolation'],
};
/**
 * Words for a family of movement patterns ("push" = the pressing patterns). A single pattern's own
 * phrases come from MOVEMENT_PATTERNS. Like those phrases, these words also stay name words.
 */
const PATTERN_WORDS: Record<string, MovementPatternId[]> = {
  push: ['horizontal-press', 'incline-press', 'vertical-press', 'chest-fly', 'elbow-extension'],
  pressing: ['horizontal-press', 'incline-press', 'vertical-press'],
  pull: ['horizontal-row', 'vertical-pull', 'straight-arm-pull', 'rear-delt-fly', 'elbow-flexion'],
  pulling: ['horizontal-row', 'vertical-pull', 'straight-arm-pull'],
  hinge: ['hip-hinge'],
};

const PATTERN_PHRASES = MOVEMENT_PATTERNS.flatMap((p) => p.phrases.map((ph) => ({ id: p.id, words: words(ph) }))).sort(
  (a, b) => b.words.length - a.words.length,
);

/** Finds `phrase` as consecutive words in `ws`; returns its start or -1. */
function find(ws: readonly string[], phrase: readonly string[]): number {
  outer: for (let i = 0; i + phrase.length <= ws.length; i++) {
    for (let j = 0; j < phrase.length; j++) if (ws[i + j] !== phrase[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * Reads gym words as intents. `dropped` names chips the user removed: words that only stood for
 * those chips are read as plain name words again, so crossing a chip out never hides what was typed.
 */
export function readQuery(text: string, dropped: (c: SuggestedChip) => boolean = () => false): QueryIntent {
  const ws = words(text);
  const intent: QueryIntent = { muscles: [], equipment: [], categories: [], patterns: [], words: [], named: [] };
  // Where what to leave out starts: the first negation word that doesn't begin a dictionary phrase.
  const phraseAt = (i: number) =>
    [EQUIPMENT_WORDS, MUSCLE_WORDS, CATEGORY_WORDS].some((dict) => Object.keys(dict).some((k) => k.split(' ')[0] === ws[i] && find(ws.slice(i), k.split(' ')) === 0));
  let cut = ws.findIndex((w, i) => NEGATIONS.has(w) && !phraseAt(i));
  if (cut < 0) cut = ws.length;
  const kept = ws.slice(0, cut);
  // A pattern phrase ("bench press") or family word ("push") stays in the words: names use them too.
  for (const p of PATTERN_PHRASES) {
    if (find(kept, p.words) >= 0) {
      intent.patterns.push(p.id);
      break;
    }
  }
  if (intent.patterns.length === 0) {
    for (const w of kept) for (const id of PATTERN_WORDS[w] ?? []) if (!intent.patterns.includes(id)) intent.patterns.push(id);
  }
  intent.patterns = intent.patterns.filter((id) => !dropped({ kind: 'pattern', id, avoid: false }));
  // Words from the cut on are already spoken for (left out), so nothing below reads them.
  const used = ws.map((_, i) => i >= cut);
  const take = <K extends 'muscle' | 'equipment' | 'category', T extends string>(kind: K, dict: Record<string, T[]>, into: T[]) => {
    const keys = Object.keys(dict).sort((a, b) => b.split(' ').length - a.split(' ').length);
    for (const key of keys) {
      const kw = key.split(' ');
      const at = find(ws, kw);
      if (at < 0 || used.slice(at, at + kw.length).some(Boolean)) continue;
      const ids = dict[key]!.filter((id) => !dropped({ kind, id, avoid: false } as SuggestedChip));
      if (ids.length === 0) continue;
      for (let k = 0; k < kw.length; k++) used[at + k] = true;
      for (const v of ids) if (!into.includes(v)) into.push(v);
    }
  };
  take('equipment', EQUIPMENT_WORDS, intent.equipment);
  take('muscle', MUSCLE_WORDS, intent.muscles);
  take('category', CATEGORY_WORDS, intent.categories);
  intent.words = ws.filter((_, i) => !used[i]);
  intent.named = kept;
  return intent;
}

/**
 * The query as typed, without what it asks to leave out ("squat no barbell" gives "squat"): the
 * text the meaning layer embeds, so a left-out word never pulls its exercises up by meaning.
 */
export function wantedText(text: string): string {
  // Cut on the lowercased text, where `words` finds the same tokens (lowercasing can change
  // lengths, as with "İ"). The embedding model is uncased, so nothing is lost.
  const lower = text.toLowerCase();
  const cut = readQuery(text).named.length;
  const tokens = [...lower.matchAll(/[a-z0-9]+/g)];
  return cut < tokens.length ? lower.slice(0, tokens[cut]!.index).trim() : lower.trim();
}

/** The chips the typed words suggest, in the order they read. */
export function chipsOf(q: QueryIntent): SuggestedChip[] {
  return [
    ...q.equipment.map((id): SuggestedChip => ({ kind: 'equipment', id, avoid: false })),
    ...q.muscles.map((id): SuggestedChip => ({ kind: 'muscle', id, avoid: false })),
    ...q.categories.map((id): SuggestedChip => ({ kind: 'category', id, avoid: false })),
    ...q.patterns.map((id): SuggestedChip => ({ kind: 'pattern', id, avoid: false })),
  ];
}
export const chipKey = (c: SuggestedChip) => `${c.avoid ? '-' : '+'}${c.kind}:${c.id}`;

/** Suggested chips without the tapped ones (already strict) and repeats. */
export function openChips(chips: readonly SuggestedChip[], filters: ExerciseFilters): SuggestedChip[] {
  const seen = new Set<string>();
  return chips.filter((c) => {
    const k = chipKey(c);
    if (seen.has(k) || isTapped(c, filters)) return false;
    seen.add(k);
    return true;
  });
}
function isTapped(c: SuggestedChip, f: ExerciseFilters): boolean {
  if (c.avoid) {
    if (c.kind === 'equipment') return f.exclude.equipment.includes(c.id);
    if (c.kind === 'muscle') return f.exclude.muscles.includes(c.id);
    if (c.kind === 'pattern') return f.exclude.patterns.includes(c.id);
    return false;
  }
  if (c.kind === 'equipment') return f.equipment.includes(c.id);
  if (c.kind === 'muscle') return f.muscles.includes(c.id);
  if (c.kind === 'category') return f.categories.includes(c.id);
  return f.patterns.includes(c.id);
}

/** Chips the user crossed out: the words' own, and the assistant's (kept apart, see `shownChips`). */
export interface CrossedChips {
  words: ReadonlySet<string>;
  answers: ReadonlySet<string>;
}

/**
 * The suggested chips to show. A crossed-out word chip stays out while its word is typed (the
 * screen forgets it once no word suggests it). A crossed-out assistant chip stays out until the box
 * is cleared, since the assistant's answer goes and comes back as the user types; it hides only the
 * assistant's copy, so typing the word later shows the word's own chip.
 */
export function shownChips(wordChips: readonly SuggestedChip[], answerChips: readonly SuggestedChip[], filters: ExerciseFilters, crossed: CrossedChips): SuggestedChip[] {
  const typed = new Set(wordChips.map(chipKey));
  const words = wordChips.filter((c) => !crossed.words.has(chipKey(c)));
  const answers = answerChips.filter((c) => !crossed.answers.has(chipKey(c)) && !typed.has(chipKey(c)));
  return openChips([...words, ...answers], filters);
}

/** Crossing a chip out: into the words' set when a word suggests it, and always into the assistant's. */
export function crossOutChip(c: SuggestedChip, wordChips: readonly SuggestedChip[], answerChips: readonly SuggestedChip[], crossed: CrossedChips): CrossedChips {
  const k = chipKey(c);
  const has = (list: readonly SuggestedChip[]) => list.some((x) => chipKey(x) === k);
  return {
    words: has(wordChips) ? new Set([...crossed.words, k]) : crossed.words,
    // Always: the assistant may suggest it later, and that copy stays out until the box is cleared.
    answers: new Set([...crossed.answers, k]),
  };
}

/**
 * A single-value picker shows only the first value of a kind; choosing in it replaces that one and
 * keeps the others (added from suggestions, shown as their own chips). Clearing it drops the first.
 */
export function firstOf<T>(list: readonly T[], v: T | null): T[] {
  const rest = list.slice(1).filter((x) => x !== v);
  return v === null ? rest : [v, ...rest];
}

/** Tapping a suggested chip makes it a strict filter. */
export function tapChip(f: ExerciseFilters, c: SuggestedChip): ExerciseFilters {
  const add = <T,>(list: readonly T[], v: T) => (list.includes(v) ? list : [...list, v]);
  if (c.avoid) {
    if (c.kind === 'equipment') return { ...f, exclude: { ...f.exclude, equipment: add(f.exclude.equipment, c.id) } };
    if (c.kind === 'muscle') return { ...f, exclude: { ...f.exclude, muscles: add(f.exclude.muscles, c.id) } };
    if (c.kind === 'pattern') return { ...f, exclude: { ...f.exclude, patterns: add(f.exclude.patterns, c.id) } };
    return f;
  }
  if (c.kind === 'equipment') return { ...f, equipment: add(f.equipment, c.id) };
  if (c.kind === 'muscle') return { ...f, muscles: add(f.muscles, c.id) };
  if (c.kind === 'category') return { ...f, categories: add(f.categories, c.id) };
  return { ...f, patterns: add(f.patterns, c.id) };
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
    for (const [g, share] of docOf(exercise).groups) load.set(g, (load.get(g) ?? 0) + share * Math.max(1, sets));
  }
  return { load, equipment, exerciseIds };
}

// ── scoring ───────────────────────────────────────────────────────────────────

interface Doc {
  name: string[];
  aliases: string[][];
  groups: Map<MuscleGroupId, number>;
}
const docs = new WeakMap<LibraryExercise, Doc>();
function docOf(e: LibraryExercise): Doc {
  let d = docs.get(e);
  if (!d) {
    d = { name: words(e.name), aliases: e.aliases.map(words), groups: muscleGroupShares(e.muscles) };
    docs.set(e, d);
  }
  return d;
}

const hasWord = (ws: readonly string[], w: string, typing = false) => ws.some((x) => x === w || ((typing || w.length >= 3) && x.startsWith(w)));

/** Highest `nameScore`: every word, in order, and the whole name. */
const NAME_SCORE_MAX = 1.4;

/**
 * 0..1.4: how well the words match the name or an alias. Prefixes count, so typing shows results
 * early; the last word is still being typed, so it matches as a prefix from its first letter.
 */
function nameScore(d: Doc, ws: readonly string[]): number {
  if (ws.length === 0) return 0;
  let best = 0;
  const joined = ws.join('');
  for (const target of [d.name, ...d.aliases]) {
    const hits = ws.filter((w, i) => hasWord(target, w, i === ws.length - 1)).length;
    let s = hits / ws.length;
    if (s === 1 && find(target, ws) >= 0) s += 0.2; // the words in order
    if (s > 1 && target.length === ws.length) s += 0.2; // the whole name
    // Spacing differs: "pull ups" = "Pullups", "chinup" = "Chin-Up".
    if (ws.length > 1 || joined.length >= 5) {
      const t = target.join('');
      if (t === joined) s = Math.max(s, NAME_SCORE_MAX);
      else if (joined.length >= 4 && t.includes(joined)) s = Math.max(s, 1);
    }
    best = Math.max(best, s);
  }
  return best;
}

const groupShare = (d: Doc, groups: readonly MuscleGroupId[]) => groups.reduce((s, g) => s + (d.groups.get(g) ?? 0), 0);
/** A muscle group counts for an exercise when it does at least this share of the work. */
const MUSCLE_SHARE_FLOOR = 0.2;

function passesFilters(e: LibraryExercise, f: ExerciseFilters, ctx: SearchContext): boolean {
  if (f.mine && !e.custom) return false;
  if (f.favorites && !ctx.favorites.has(e.id)) return false;
  if (f.categories.length && !f.categories.some((c) => e.categories.includes(c))) return false;
  if (f.equipment.length && !f.equipment.some((q) => e.equipment.includes(q))) return false;
  if (f.patterns.length && !f.patterns.includes(e.movementPattern)) return false;
  // A muscle filter keeps exercises where that group does a real part of the work.
  if (f.muscles.length && groupShare(docOf(e), f.muscles) < MUSCLE_SHARE_FLOOR) return false;
  const x = f.exclude;
  if (x.equipment.some((q) => e.equipment.includes(q))) return false;
  if (x.patterns.includes(e.movementPattern)) return false;
  if (x.muscles.length && groupShare(docOf(e), x.muscles) >= MUSCLE_SHARE_FLOOR) return false;
  return true;
}

/** Whether a chip holds for an exercise, 0..1. Muscles count by share: half the work or more is a full fit. */
function chipFit(e: LibraryExercise, c: SuggestedChip): number {
  if (c.kind === 'equipment') return e.equipment.includes(c.id) ? 1 : 0;
  if (c.kind === 'category') return e.categories.includes(c.id) ? 1 : 0;
  if (c.kind === 'pattern') return e.movementPattern === c.id ? 1 : 0;
  const share = docOf(e).groups.get(c.id) ?? 0;
  return share < MUSCLE_SHARE_FLOOR ? 0 : Math.min(1, share / 0.5);
}

/**
 * -1..1 for the suggested chips: the share of the kinds suggested (muscle, equipment, …) that the
 * exercise fits, less the share of avoid kinds it hits. Chips of one kind are alternatives: "home"
 * suggests bodyweight, bands or dumbbells, and any one of them fits.
 */
function suggestedFit(e: LibraryExercise, chips: readonly SuggestedChip[]): { fit: number; any: boolean } {
  const want = new Map<string, number>();
  const avoid = new Map<string, number>();
  for (const c of chips) {
    const into = c.avoid ? avoid : want;
    into.set(c.kind, Math.max(into.get(c.kind) ?? 0, chipFit(e, c)));
  }
  let fit = 0;
  let any = false;
  for (const v of want.values()) {
    fit += v;
    if (v > 0) any = true;
  }
  let hit = 0;
  for (const v of avoid.values()) if (v > 0) hit++;
  return { fit: (want.size ? fit / want.size : 0) - (avoid.size ? hit / avoid.size : 0), any };
}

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
    const rg = [...docOf(r).groups].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (rg) b += 0.25 * (docOf(e).groups.get(rg) ?? 0);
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
  for (const [g, share] of docOf(e).groups) {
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

/** Meaning blend (layer 2), as in swole-gpt: 0.75 meaning + 0.25 words, +0.2 for the pattern the query names. */
export const MEANING_WEIGHT = 0.75;
export const WORDS_WEIGHT = 0.25;
export const PATTERN_BOOST = 0.2;
/** With meaning, an exercise that no word or chip matches is listed only from this cosine up (swole-gpt's floor). */
export const MEANING_FLOOR = 0.22;
/** Suggested chips move a result by up to this much either way. */
const SUGGESTED_WEIGHT = 0.5;

interface Scored {
  e: LibraryExercise;
  s: number;
  byName: number;
}

function score(input: RankInput): Scored[] {
  const { items, query, filters, ctx, meaning } = input;
  const chips = input.suggested;
  // A word chip neither suggested nor tapped was crossed out: its words are name words again.
  const live = new Set(chips.map(chipKey));
  const q = readQuery(query, (c) => !live.has(chipKey(c)) && !isTapped(c, filters));
  const all = q.named;
  const wantChips = chips.some((c) => !c.avoid);
  // Every intent the words name is already a tapped filter, so every exercise left fits them.
  const wordChips = chipsOf(q);
  const tappedAll = wordChips.length > 0 && openChips(wordChips, filters).length === 0;
  const out: Scored[] = [];
  for (const e of items) {
    if (!passesFilters(e, filters, ctx)) continue;
    if (all.length === 0 && !wantChips && !meaning) {
      // Nothing asked for, maybe things to avoid ("no barbell" once the assistant answers): every
      // exercise, the avoided ones ranked lower (context can still lift a favourite above others).
      out.push({ e, s: SUGGESTED_WEIGHT * suggestedFit(e, chips).fit + contextBoost(e, ctx), byName: 0 });
      continue;
    }
    const d = docOf(e);
    const byName = nameScore(d, all);
    const leftover = nameScore(d, q.words);
    const samePattern = q.patterns.includes(e.movementPattern);
    const sug = suggestedFit(e, chips);
    const cos = meaning?.get(e.id);
    // Words read as chips count through the chips, not again as name words ("chest" in "db chest"
    // shouldn't lift Chest Stretch over a dumbbell press), unless the whole query is the name.
    const lexical = byName >= 1 ? byName : q.words.length < all.length ? leftover * (q.words.length / all.length) : byName;

    // Listed: a name match; or a fit to a suggested chip when the words left over (if any) match
    // too; or (once meaning answers) a close enough meaning.
    const wordsHold = q.words.length === 0 || leftover >= 0.5 || samePattern;
    const byChip = wordsHold && ((wantChips && sug.any) || tappedAll);
    const byMeaning = cos !== undefined && cos >= MEANING_FLOOR;
    if (byName < 0.5 && !byChip && !byMeaning) continue;

    let s = meaning
      ? MEANING_WEIGHT * (cos ?? 0) + WORDS_WEIGHT * Math.min(1, lexical / NAME_SCORE_MAX) + (samePattern ? PATTERN_BOOST : 0)
      : lexical + (samePattern ? 0.6 : 0);
    s += SUGGESTED_WEIGHT * sug.fit + contextBoost(e, ctx);
    out.push({ e, s, byName });
  }
  return out;
}

const order = (a: Scored, b: Scored) => b.s - a.s || a.e.name.localeCompare(b.e.name);

/** Layers 1 and 2: one scorer, with or without meaning. */
export const exerciseRanker: ExerciseRanker = {
  rank(input) {
    const scored = score(input);
    // Plain words (no muscle, gear or type chip, no meaning yet) that some names match in full: those
    // names are the answer. Half matches ("up" in Sit-Up) would only bury them, and "pull ups" should
    // find what "pullups" finds. Once meaning answers, its floor decides how far the list reaches.
    const plain = !input.meaning && readQuery(input.query).named.length > 0 && input.suggested.every((c) => c.kind === 'pattern');
    const exact = plain && scored.some((x) => x.byName >= 1);
    const kept = exact ? scored.filter((x) => x.byName >= 1) : scored;
    kept.sort(order);
    return kept.map((x) => x.e);
  },
};

/** One call for the common case: the words typed suggest their own chips, none removed. */
export function searchExercises(
  items: readonly LibraryExercise[],
  query: string,
  filters: ExerciseFilters,
  ctx: SearchContext,
  extra: { suggested?: readonly SuggestedChip[]; meaning?: ReadonlyMap<string, number> } = {},
): LibraryExercise[] {
  const suggested = extra.suggested ?? openChips(chipsOf(readQuery(query)), filters);
  return exerciseRanker.rank({ items, query, filters, ctx, suggested, meaning: extra.meaning });
}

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
  const usable = items.filter((e) => !e.deleted && e.id !== ctx.replacing?.id && passesFilters(e, filters, ctx));
  let suggested: LibraryExercise[] = [];
  if (ctx.mode === 'replace' && ctx.replacing) {
    suggested = usable
      .map((e) => ({ e, s: contextBoost(e, ctx), byName: 0 }))
      .sort(order)
      .slice(0, 8)
      .map((x) => x.e);
  } else if (ctx.mode === 'add' && ctx.session.exerciseIds.size > 0) {
    const personal = { ...ctx, mode: 'browse' as const };
    suggested = usable
      .filter((e) => !ctx.session.exerciseIds.has(e.id))
      .map((e) => ({ e, s: sessionFit(e, ctx.session), byName: 0 }))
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
 * Exercises whose name reads the same as `name`: the same words in any order, or the same letters
 * with the spacing ignored ("Pull ups" and "Pullups", "Push Sled" and "Sled Push"). Used to warn
 * before someone makes a second copy of an exercise the library already has.
 */
export function sameNamed(items: readonly LibraryExercise[], name: string, exceptId?: string): LibraryExercise[] {
  const ws = words(name);
  if (ws.length === 0) return [];
  const key = [...ws].sort().join(' ');
  const joined = ws.join('');
  return items.filter((e) => {
    if (e.id === exceptId) return false;
    return [e.name, ...e.aliases].some((n) => {
      const other = words(n);
      return [...other].sort().join(' ') === key || other.join('') === joined;
    });
  });
}
