import {
  MOVEMENT_PATTERNS,
  muscleGroupShares,
  type CategoryId,
  type EquipmentId,
  type MovementPatternId,
  type MuscleGroupId,
} from '@swole/shared';
import type { LibraryExercise } from './library';

/**
 * Exercise search, layer 1 (ADR 0021): words, gym slang and context, all on the phone, instant.
 * The query is read as intents ("db chest" = Dumbbell + Chest) plus the words left over, which
 * are matched against names and aliases. Later layers (meaning-based search, a small on-device
 * model) plug in as other `ExerciseRanker`s and take the same input.
 */

export interface ExerciseFilters {
  categories: readonly CategoryId[];
  equipment: readonly EquipmentId[];
  muscles: readonly MuscleGroupId[];
  favorites: boolean;
  mine: boolean;
}
export const NO_FILTERS: ExerciseFilters = { categories: [], equipment: [], muscles: [], favorites: false, mine: false };

export interface SearchContext {
  favorites: ReadonlySet<string>;
  /** Sessions per exercise (from its stats). */
  sessions: ReadonlyMap<string, number>;
  /** Replacing this exercise: similar ones come first. */
  replacing?: LibraryExercise;
}

export interface QueryIntent {
  muscles: MuscleGroupId[];
  equipment: EquipmentId[];
  categories: CategoryId[];
  pattern: MovementPatternId | null;
  /** Words that weren't an intent: matched against names. */
  words: string[];
}

export interface ExerciseRanker {
  rank(items: readonly LibraryExercise[], query: string, filters: ExerciseFilters, ctx: SearchContext): LibraryExercise[];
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
  quad: ['quads'], quadricep: ['quads'], hamstring: ['hamstrings'], ham: ['hamstrings'],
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
  bodyweight: ['bodyweight'], calisthenic: ['bodyweight'], 'no equipment': ['bodyweight'], 'at home': ['bodyweight', 'bands', 'dumbbell'], home: ['bodyweight', 'bands', 'dumbbell'],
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

export function readQuery(text: string): QueryIntent {
  const ws = words(text);
  const intent: QueryIntent = { muscles: [], equipment: [], categories: [], pattern: null, words: [] };
  for (const p of PATTERN_PHRASES) {
    if (find(ws, p.words) >= 0) {
      intent.pattern = p.id;
      break;
    }
  }
  const used = new Array<boolean>(ws.length).fill(false);
  const take = <T,>(dict: Record<string, T[]>, into: T[]) => {
    const keys = Object.keys(dict).sort((a, b) => b.split(' ').length - a.split(' ').length);
    for (const key of keys) {
      const kw = key.split(' ');
      for (let at = find(ws, kw); at >= 0 && !used.slice(at, at + kw.length).some(Boolean); at = -1) {
        for (let k = 0; k < kw.length; k++) used[at + k] = true;
        for (const v of dict[key]!) if (!into.includes(v)) into.push(v);
      }
    }
  };
  take(EQUIPMENT_WORDS, intent.equipment);
  take(MUSCLE_WORDS, intent.muscles);
  take(CATEGORY_WORDS, intent.categories);
  intent.words = ws.filter((_, i) => !used[i]);
  return intent;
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

/**
 * 0..1+: how well the words match the name or an alias. Prefixes count, so typing shows results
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
      if (t === joined) s = Math.max(s, 1.4);
      else if (joined.length >= 4 && t.includes(joined)) s = Math.max(s, 1);
    }
    best = Math.max(best, s);
  }
  return best;
}

const groupShare = (d: Doc, groups: readonly MuscleGroupId[]) => groups.reduce((s, g) => s + (d.groups.get(g) ?? 0), 0);

function passesFilters(e: LibraryExercise, f: ExerciseFilters, ctx: SearchContext): boolean {
  if (f.mine && !e.custom) return false;
  if (f.favorites && !ctx.favorites.has(e.id)) return false;
  if (f.categories.length && !f.categories.some((c) => e.categories.includes(c))) return false;
  if (f.equipment.length && !f.equipment.some((q) => e.equipment.includes(q))) return false;
  // A muscle filter keeps exercises where that group does a real part of the work.
  if (f.muscles.length && groupShare(docOf(e), f.muscles) < 0.2) return false;
  return true;
}

function contextBoost(e: LibraryExercise, ctx: SearchContext): number {
  let b = 0;
  if (ctx.favorites.has(e.id)) b += 0.1;
  const n = ctx.sessions.get(e.id) ?? 0;
  if (n > 0) b += Math.min(0.15, 0.04 * Math.log2(1 + n));
  const r = ctx.replacing;
  if (r && r.id !== e.id) {
    if (r.movementPattern !== 'other' && r.movementPattern === e.movementPattern) b += 0.35;
    const rg = [...docOf(r).groups].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (rg) b += 0.25 * (docOf(e).groups.get(rg) ?? 0);
  }
  return b;
}

/** Layer 1: lexical + intents + context. */
export const lexicalRanker: ExerciseRanker = {
  rank(items, query, filters, ctx) {
    const q = readQuery(query);
    const all = words(query);
    const hasIntent = q.muscles.length + q.equipment.length + q.categories.length > 0;
    const scored: { e: LibraryExercise; s: number; byName: number }[] = [];
    for (const e of items) {
      if (!passesFilters(e, filters, ctx)) continue;
      const d = docOf(e);
      if (all.length === 0) {
        scored.push({ e, s: contextBoost(e, ctx), byName: 0 });
        continue;
      }
      const byName = nameScore(d, all);
      const leftover = nameScore(d, q.words);
      const samePattern = q.pattern != null && e.movementPattern === q.pattern;
      const muscle = q.muscles.length ? groupShare(d, q.muscles) : 1;
      const equip = q.equipment.length ? (q.equipment.some((x) => e.equipment.includes(x)) ? 1 : 0) : 1;
      const cat = q.categories.length ? (q.categories.some((x) => e.categories.includes(x)) ? 1 : 0) : 1;
      // Everything the user named as an intent must hold, unless the whole query is the name.
      const intentsHold = muscle >= 0.2 && equip === 1 && cat === 1;
      const wordsHold = q.words.length === 0 || leftover >= 0.5 || samePattern;
      if (byName < 1 && !(hasIntent && intentsHold && wordsHold) && !(samePattern && intentsHold)) {
        if (byName < 0.5 || hasIntent) continue;
      }
      let s = byName;
      if (samePattern) s += 0.6;
      if (hasIntent && intentsHold) s += 0.3 + 0.5 * Math.min(1, q.muscles.length ? muscle : 0.5);
      s += contextBoost(e, ctx);
      scored.push({ e, s, byName });
    }
    // Plain words (no muscle, gear or type in them) that some names match in full: those names are
    // the answer. Half matches ("up" in Sit-Up) and look-alikes by movement would only bury them,
    // and "pull ups" should find what "pullups" finds.
    const exact = !hasIntent && all.length > 0 && scored.some((x) => x.byName >= 1);
    const kept = exact ? scored.filter((x) => x.byName >= 1) : scored;
    kept.sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name));
    return kept.map((x) => x.e);
  },
};

export const searchExercises = (items: readonly LibraryExercise[], query: string, filters: ExerciseFilters, ctx: SearchContext) =>
  lexicalRanker.rank(items, query, filters, ctx);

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
