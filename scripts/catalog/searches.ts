// What lifters type for each catalogue exercise, written ahead of time by a large language model that read the whole library
// (ADR 0118), and what is learned from it. Nothing here is a hand-made word list: the model writes, this file counts and fits.
//   1. npm run catalog:searches -- todo /tmp/todo.json     the exercises with no searches yet, or changed since, and the brief
//   2. a strong language model answers it: {"<id>": {"names": [...], "use": 1..5}}
//   3. npm run catalog:searches -- add /tmp/answers.json   checks and packs them, learns which words stand for each other,
//      fits the ranking on data/exercises/searches/fit.json and reports on test.json, which nothing is fitted on
// `npm run catalog:check` (in npm test) fails while an exercise of the catalogue has no searches, so a release can't forget them.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { librarySearchesSchema, likeness, searchFactsSchema, type SearchFacts, staleSearches, textPieces, textWords, titlesHash, type Exercise, type LibrarySearches, type MatchWeights, type SearchWeights } from '@swole/shared';
import { NO_FILTERS, NO_SESSION, searchExercises, type SearchContext } from '../../apps/mobile/src/features/exercises/search.ts';
import type { LibraryExercise } from '../../apps/mobile/src/features/exercises/library.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SNAPSHOT = join(root, 'apps/mobile/src/features/exercises/catalog-snapshot.json');
export const SEARCHES = join(root, 'apps/mobile/src/features/exercises/catalog-searches.json');
const SETS = join(root, 'data/exercises/searches');
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const library = () => json<{ exercises: Exercise[] }>(SNAPSHOT).exercises;
const packed = (): LibrarySearches => librarySearchesSchema.parse(json(SEARCHES));

const BRIEF = `For every exercise write how lifters would search for THAT exercise, from your own knowledge of the gym.
"names": 3 to 10 short lowercase phrases: its other names, the shorthand and initials lifters use, how it is said in the gym.
Leave out its own name and aliases, and misspellings. Only phrases for which it would be a right first answer; rare ones can have 1 to 3.
"use": 1 to 5, how commonly lifters do it (5: nearly every programme has it). Answer as JSON: {"<id>": {"names": [], "use": n}}.`;

/** A search somebody would type, and the exercises that answer it: first (`ok`), or further down the same list (`fine`). */
interface Labelled {
  q: string;
  kind: string;
  ok: string[];
  fine?: string[];
}
export const labelled = (set: 'fit' | 'test') => json<Labelled[]>(join(SETS, `${set}.json`));

type Titles = Map<string, string[]>;
const titlesOf = (exercises: readonly Exercise[], rows: LibrarySearches['rows']): Titles => new Map(exercises.map((e) => [e.id, [e.name, ...e.aliases, ...(rows[e.id]?.names ?? [])]]));

/**
 * Words that stand for each other, learned from the titles: two titles of one exercise that are the same but for one stretch
 * ("incline db press", "incline dumbbell press") say so once. Kept when that is so for half of the exercises with the rarer one.
 */
export function learnSame(titles: Titles): Record<string, string[]> {
  const swaps = new Map<string, Set<string>>();
  const uses = new Map<string, Set<string>>();
  const note = (m: Map<string, Set<string>>, k: string, id: string) => m.get(k)?.add(id) ?? m.set(k, new Set([id]));
  for (const [id, list] of titles) {
    const all = list.map(textWords);
    for (const a of all) {
      for (let i = 0; i < a.length; i++) for (const n of [1, 2]) if (i + n <= a.length) note(uses, a.slice(i, i + n).join(' '), id);
      for (const b of all) {
        const short = Math.min(a.length, b.length);
        let head = 0;
        while (head < short && a[head] === b[head]) head++;
        let tail = 0;
        while (tail < short - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
        const [x, y] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
        if (head + tail > 0 && x.length && y.length && x.length <= 2 && y.length <= 2) note(swaps, `${x.join(' ')}\n${y.join(' ')}`, id);
      }
    }
  }
  const out: Record<string, string[]> = {};
  for (const [pair, ids] of swaps) {
    const [x, y] = pair.split('\n') as [string, string];
    if (ids.size >= 3 && ids.size / Math.min(uses.get(x)!.size, uses.get(y)!.size) >= 0.5) (out[x] ??= []).push(y);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, v.sort()]));
}

/** A movement's words that lifts are called by ("row", "curl") find those lifts, by their names; only the others ("push day") ask for the movement. */
function withoutNames(facts: SearchFacts, exercises: readonly Exercise[]): SearchFacts {
  const names = exercises.map((e) => ` ${textWords(e.name).join(' ')}`);
  const called = (p: string) => names.some((n) => n.includes(` ${textWords(p).join(' ').replace(/s$/, '')}`));
  return { ...facts, pattern: Object.fromEntries(Object.entries(facts.pattern).map(([id, ps]) => [id, ps.filter((p) => !called(p))])) };
}

// ── fitting and measuring ─────────────────────────────────────────────────────

/** Nobody in particular: no favourites, no history. */
const ANYONE: SearchContext = { mode: 'browse', favorites: new Set(), sessions: new Map(), lastDone: new Map(), session: NO_SESSION, now: 0 };
let shelf: LibraryExercise[] | undefined;
const onThePhone = (): LibraryExercise[] => (shelf ??= library().map((e) => ({ ...e, custom: false, deleted: false, changedAt: null })));
/** What the phone lists (features/exercises/search.ts), best first. */
export const list = (q: string, s: LibrarySearches): string[] => searchExercises(onThePhone(), q, NO_FILTERS, ANYONE, s).map((e) => e.id);

interface Report {
  first: number;
  top3: number;
  listed: number;
  f1: number;
}
function measure(s: LibrarySearches, set: readonly Labelled[]): Report {
  const r: Report = { first: 0, top3: 0, listed: 0, f1: 0 };
  const sizes: number[] = [];
  for (const x of set) {
    const got = list(x.q, s);
    const ok = new Set(x.ok);
    const good = new Set([...x.ok, ...(x.fine ?? [])]);
    if (got[0] && ok.has(got[0])) r.first++;
    if (got.slice(0, 3).some((id) => ok.has(id))) r.top3++;
    r.f1 += (2 * got.filter((id) => good.has(id)).length) / (got.length + good.size) / set.length;
    sizes.push(got.length);
  }
  r.listed = sizes.sort((a, b) => a - b)[sizes.length >> 1]!;
  return r;
}
/** Two slips of a thumb in a text, always the same ones for the same seed: a letter dropped, doubled, or swapped with the next. */
export function slip(text: string, seed: number): string {
  let out = text;
  for (const n of [seed, seed * 7 + 3]) {
    const at = 1 + (n % Math.max(1, out.length - 2));
    out = [out.slice(0, at) + out.slice(at + 1), out.slice(0, at + 1) + out.slice(at), out.slice(0, at) + (out[at + 1] ?? '') + out[at] + out.slice(at + 2)][n % 3]!;
  }
  return out;
}
/** How little alike a right answer can be: what 98 in 100 titles still are with two slips in them. */
export function leastOf(titles: readonly string[], w: MatchWeights): number {
  const reached = titles
    .map((t, i) => {
      const typed = textPieces(slip(t, i + 11), true);
      const own = textPieces(t);
      return likeness([...typed].filter((p) => own.has(p)).length, typed.size, own.size, w);
    })
    .sort((x, y) => x - y);
  return Math.floor(reached[Math.floor(reached.length * 0.02)]! * 100) / 100;
}
const TRY = { alike: [0, 0.1, 0.2, 0.3, 0.5], use: [0, 0.05, 0.1, 0.2], typed: [0.7, 0.8, 0.9], name: [0.01, 0.05, 0.1], near: [0.7, 0.75, 0.8, 0.85] };
/** The weights that put a right exercise first and list the right ones most often on fit.json; `least` is fitted on slips (`leastOf`). */
export function fit(made: Omit<LibrarySearches, 'weights'>): SearchWeights {
  const set = labelled('fit');
  const common = [...titlesOf(library(), made.rows)].filter(([id]) => (made.rows[id]?.use ?? 0) >= 4).map(([, names], i) => names[i % names.length]!);
  const whole = (w: Omit<SearchWeights, 'least'>): SearchWeights => ({ ...w, least: leastOf(common, w) });
  let w = whole({ typed: 0.8, name: 0.01, use: 0.1, alike: 0.1, near: 0.8 });
  let best = -1;
  // One weight at a time, twice round.
  for (let round = 0; round < 2; round++)
    for (const key of Object.keys(TRY) as (keyof typeof TRY)[])
      for (const v of TRY[key]) {
        const tried = whole({ ...w, [key]: v });
        const m = measure({ ...made, weights: tried }, set);
        const r = (m.first + m.top3) / set.length + m.f1;
        if (r > best) [best, w] = [r, tried];
      }
  return w;
}
export function report(s: LibrarySearches, set: 'fit' | 'test'): Report & { of: number; kinds: Record<string, string>; missed: string[] } {
  const all = labelled(set);
  const kinds: Record<string, string> = {};
  for (const k of new Set(all.map((x) => x.kind))) {
    const of = all.filter((x) => x.kind === k);
    const m = measure(s, of);
    kinds[k] = `${m.first}/${m.top3} of ${of.length}`;
  }
  const missed = all.filter((x) => !list(x.q, s).slice(0, 3).some((id) => x.ok.includes(id))).map((x) => x.q);
  return { ...measure(s, all), of: all.length, kinds, missed };
}

// ── the commands ──────────────────────────────────────────────────────────────

const write = (s: LibrarySearches) =>
  writeFileSync(
    SEARCHES,
    `{\n"weights": ${JSON.stringify(s.weights)},\n"same": {\n${Object.entries(s.same).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n},\n"facts": ${JSON.stringify(s.facts)},\n"rows": {\n${Object.entries(s.rows).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n}\n`,
  );

function main(command: string | undefined, path: string | undefined): void {
  const exercises = library();
  if (command === 'todo' && path) {
    const todo = new Set(staleSearches(packed(), exercises));
    writeFileSync(path, JSON.stringify({ brief: BRIEF, exercises: exercises.filter((e) => todo.has(e.id)).map(({ id, name, aliases, equipment, movementPattern, description }) => ({ id, name, aliases, equipment, movementPattern, description })) }, null, 1));
    console.log(`${todo.size} exercises to write searches for, in ${path}`);
  } else if (command === 'add' && path) {
    const { facts: words, ...answers } = json<Record<string, { names: string[]; use: number }> & { facts?: SearchFacts }>(path);
    const now = packed();
    const old = now.rows;
    const facts = withoutNames(words ? searchFactsSchema.parse(words) : now.facts, exercises);
    const gone = Object.values(facts.first).flat().filter((id) => !exercises.some((e) => e.id === id));
    if (gone.length) throw new Error(`the lists of what comes first name exercises that are not in the library: ${gone.join(', ')}`);
    const rows: LibrarySearches['rows'] = {};
    for (const e of exercises) {
      const a = answers[e.id];
      const own = new Set([e.name, ...e.aliases].map((n) => textWords(n).join(' ')));
      if (a) rows[e.id] = { of: titlesHash(e), names: [...new Set(a.names.map((n) => textWords(n).join(' ')))].filter((n) => n && !own.has(n)), use: a.use };
      else if (old[e.id]) rows[e.id] = old[e.id]!;
    }
    const titles = titlesOf(exercises, rows);
    const learned = { rows, same: learnSame(titles), facts };
    const made = librarySearchesSchema.parse({ ...learned, weights: fit(learned) });
    write(made);
    for (const set of ['fit', 'test'] as const) {
      const { missed, ...r } = report(made, set);
      console.log(set, JSON.stringify(r), `${missed.length} missed`);
    }
    console.log('weights', JSON.stringify(made.weights), 'words learned', Object.keys(made.same).length);
  } else if (command === 'check') {
    const stale = staleSearches(packed(), exercises);
    if (stale.length) throw new Error(`${stale.length} exercises have no searches written for them, or changed since (npm run catalog:searches -- todo): ${stale.slice(0, 8).join(', ')}`);
    console.log(`searches written for all ${exercises.length} exercises`);
  } else throw new Error('catalog:searches -- todo <file> | add <file> | check');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv[2], process.argv[3]);
