// Fits the numbers search ranks with (packages/shared/src/search-rank.ts, ADR 0118) on labelled searches, and reports how both
// libraries do. Nobody sets one by hand: run it after training (scripts/search/train.py) or when what it is fitted on changes.
//   npm run search:fit -- exercises|foods       fits, writes the weights into the app's file, and reports
//   npm run search:fit -- report                only reports; `report last` adds the second set of meanings (intent-test-2.json), which is looked at once, at the end
// Fitted on: names and short forms (data/exercises/searches/fit.json, data/foods/golden.json), names with slips of a thumb in them,
// what people mean (data/search/*/practice.json), and what a broad ask opens with (data/search/exercises/staples.json). Reported on sets that nothing is fitted or trained on: names (data/exercises/
// searches/test.json, data/foods/searches-test.json) and meaning (data/search/*/intent-test.json).
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { CATALOGUE_ACCOUNT, answers, rankFoods, rankWeightsSchema, type RankWeights } from '@swole/shared';
import { foodSearches, weighFoodSearch } from '../../apps/mobile/src/data/foodSearch.ts';
import type { LibraryExercise } from '../../apps/mobile/src/features/exercises/library.ts';
import { NO_FILTERS, NO_SESSION, librarySearches, rankExercises, weigh, type SearchContext } from '../../apps/mobile/src/features/exercises/search.ts';
import { catalogueFromPack } from '../foods/accept.ts';
import { PACK } from '../foods/build.ts';
import { measuredSearches, plainSearch } from './judged.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = <T>(path: string): T => JSON.parse(readFileSync(join(root, path), 'utf8')) as T;
const APP = 'apps/mobile/src/features/';

/** A search, what answers it, what is also right further down, and what breaks what was asked. */
interface Labelled {
  q: string;
  kind?: string;
  ok: readonly string[];
  fine?: readonly string[];
  wrong?: readonly string[];
}
type Library = 'exercises' | 'foods';
interface Kit {
  file: string;
  weights: RankWeights;
  /** What a search is ranked on with these weights, kept so that the others can be tried fast. */
  ready(q: string, w: RankWeights): { rank(w: RankWeights): string[]; best: number; wish: number; answers(w: RankWeights): boolean };
  /** One id for what is the same thing (a family of foods). */
  same(id: string): string;
  names: readonly Labelled[];
  /** Broad asks ("chest", "leg day"), and what to open with. */
  staples: readonly Labelled[];
  tested: readonly Labelled[];
  /** Titles people type, each with its item. */
  titles: readonly (readonly [title: string, id: string])[];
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
const common = (rows: Record<string, { names: string[]; use: number }>, name: (id: string) => string) =>
  Object.entries(rows).filter(([, r]) => r.use >= 4).map(([id, r], i) => [[name(id), ...r.names][i % (r.names.length + 1)]!, id] as const);

const kits: Record<Library, () => Kit> = {
  exercises() {
    const items = json<{ exercises: LibraryExercise[] }>(`${APP}exercises/catalog-snapshot.json`).exercises.map((e) => ({ ...e, custom: false, deleted: false, changedAt: null }));
    const nobody: SearchContext = { mode: 'browse', favorites: new Set(), sessions: new Map(), lastDone: new Map(), session: NO_SESSION, now: 0 };
    const name = new Map(items.map((e) => [e.id, e.name]));
    return {
      file: `${APP}exercises/catalog-searches.json`,
      weights: librarySearches().weights,
      ready(q, w) {
        const x = weigh(items, q, w);
        const kept = items.map((_, i) => x.of(i));
        const held = { ...x, of: (i: number) => kept[i]! };
        return { rank: (v) => rankExercises(items, held, NO_FILTERS, nobody, v).map((e) => e.id), best: x.best, wish: Math.max(0, ...x.asked.want), answers: (v) => answers(x.asked, x.best, v) };
      },
      same: (id) => id,
      names: json('data/exercises/searches/fit.json'),
      staples: json('data/search/exercises/staples.json'),
      tested: json('data/exercises/searches/test.json'),
      titles: common(librarySearches().rows, (id) => name.get(id)!),
    };
  },
  foods() {
    const sql = catalogueFromPack(PACK);
    const rows = sql.getAllSync<{ id: string; name: string; family: string | null }>(
      'SELECT f.id AS id, r.name AS name, f.family_id AS family FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision WHERE f.owner_id = ?',
      CATALOGUE_ACCOUNT,
    );
    const family = new Map(rows.map((f) => [f.id, f.family ?? f.id]));
    const name = new Map(rows.map((f) => [f.id, f.name]));
    return {
      file: `${APP}diet/food-searches.json`,
      weights: foodSearches().weights,
      ready(q, w) {
        const { asked, weighed } = weighFoodSearch(sql, '00000000-0000-4000-8000-000000000001', q, {}, { ...foodSearches(), weights: w });
        const best = weighed.reduce((a, x) => Math.max(a, x.seen.typed, x.seen.wanted), 0);
        return { rank: (v) => rankFoods(asked, weighed, v).map((f) => f.id), best, wish: Math.max(0, ...asked.want), answers: (v) => answers(asked, best, v) };
      },
      same: (id) => family.get(id) ?? id,
      names: json<{ queries: { q: string; expect: string[] }[] }>('data/foods/golden.json').queries.map((x) => ({ q: x.q, ok: x.expect })),
      staples: [],
      tested: json('data/foods/searches-test.json'),
      titles: common(foodSearches().rows, (id) => name.get(id)!).filter((_, i) => i % 4 === 0),
    };
  },
};
const meant = (library: Library, set: 'practice' | 'intent-test' | 'intent-test-2') => json<Labelled[]>(`data/search/${library}/${set}.json`);

interface Score {
  first: number;
  top3: number;
  /** Of the first five: how many are right, and how many break what was asked. */
  right5: number;
  broke5: number;
  /** Of the first five, how many are right or as good as right, where that was said. */
  fine5: number;
  /** How well the whole list matches the right answers, 0 to 1. */
  listed: number;
  length: number;
}
type Ranked = readonly { x: Labelled; got: string[] }[];
function scored(k: Kit, all: Ranked): Score {
  const n = all.length;
  const s: Score = { first: 0, top3: 0, right5: 0, broke5: 0, fine5: 0, listed: 0, length: 0 };
  const lengths: number[] = [];
  for (const { x, got } of all) {
    const ids = got.map(k.same);
    const ok = new Set(x.ok.map(k.same));
    const good = new Set([...ok, ...(x.fine ?? []).map(k.same)]);
    const wrong = new Set((x.wrong ?? []).map(k.same));
    if (ok.has(ids[0]!)) s.first++;
    if (ids.slice(0, 3).some((id) => ok.has(id))) s.top3++;
    s.right5 += ids.slice(0, 5).filter((id) => ok.has(id)).length / 5 / n;
    s.broke5 += ids.slice(0, 5).filter((id) => wrong.has(id)).length / 5 / n;
    s.fine5 += ids.slice(0, 5).filter((id) => good.has(id)).length / Math.min(5, good.size) / n;
    s.listed += (2 * ids.filter((id) => good.has(id)).length) / Math.max(1, ids.length + good.size) / n;
    lengths.push(ids.length);
  }
  return { ...s, length: lengths.sort((a, b) => a - b)[n >> 1]! };
}

/** The same numbers every time. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ORDERS = ['steep', 'turn', 'named', 'own', 'use', 'source', 'also', 'alsoNot', 'words', 'common', 'not', 'left', 'leftFrom'] as const;
/** These change what is compared, not only how it is weighed, so trying one reads every search again. */
const COMPARES = ['typed', 'many'] as const;

/** What the numbers are fitted on: nothing that the report measures, should anyone have written the same search twice. */
export function fittedOn(library: Library, k: Kit = kits[library]()) {
  const measured = measuredSearches(library);
  const kept = (set: readonly Labelled[]) => set.filter((x) => !measured.has(plainSearch(x.q)));
  return { names: kept(k.names), slips: k.titles.filter(([t]) => t.length > 5).filter((_, i) => i % 3 === 0).slice(0, 140).map(([t, id], i): Labelled => ({ q: slip(t, i + 11), ok: [id] })), meant: kept(meant(library, 'practice')), staples: kept(k.staples) };
}

/** What a person ruled out is worse than what is only not meant, this many times over. */
const RULED_OUT = 4;
/** One climb from where the numbers stand, by the dice of `seed`; the best of several is kept. */
function fit(library: Library, rounds: number, seed = 1): { w: RankWeights; best: number } {
  const k = kits[library]();
  const sets = fittedOn(library, k);
  const ready = (w: RankWeights) => Object.values(sets).map((set) => set.map((x) => ({ x, r: k.ready(x.q, w) })));
  const worth = (w: RankWeights, at: ReturnType<typeof ready>) =>
    at.reduce((sum, set) => {
      if (!set.length) return sum;
      const s = scored(k, set.map(({ x, r }) => ({ x, got: r.rank(w) })));
      return sum + (s.first + s.top3 / 2) / set.length + (set[0]?.x.wrong ? s.right5 - RULED_OUT * s.broke5 : 0) + (set[0]?.x.fine && set[0].x.kind !== 'broad' ? s.fine5 : 0) + (set[0]?.x.kind === 'broad' ? s.right5 : 0);
    }, 0);
  const roll = dice(seed);
  let w: RankWeights = { ...k.weights };
  let at = ready(w);
  let best = worth(w, at);
  for (let i = 0; i < rounds; i++) {
    const compare = i % 10 === 9;
    const keys: readonly (keyof RankWeights)[] = compare ? [COMPARES[((i / 10) | 0) % COMPARES.length]!] : ORDERS.filter(() => roll() < 2.2 / ORDERS.length);
    if (!keys.length) continue;
    const tried = { ...w };
    for (const key of keys) tried[key] = Math.max(0.005, w[key]) * Math.exp((roll() + roll() + roll() - 1.5) * 1.1);
    tried.typed = Math.min(0.97, tried.typed);
    const there = compare ? ready(tried) : at;
    const r = worth(tried, there);
    if (r >= best) [best, w, at] = [r, tried, there];
  }
  // How far down a list still answers: what matches the right answers best, for names and for meanings.
  const steps = Array.from({ length: 12 }, (_, i) => 0.4 + i * 0.05);
  const list = (key: 'near' | 'nearMeant', set: 0 | 2) => {
    // Golden foods say only what comes first: a name's list is judged on exercises, whose searches say what belongs further down.
    if (key === 'near' && library === 'foods') return librarySearches().weights.near;
    const of = steps.map((v) => scored(k, at[set]!.map(({ x, r }) => ({ x, got: r.rank({ ...w, [key]: v }) }))).listed);
    return steps[of.indexOf(Math.max(...of))]!;
  };
  w.near = list('near', 0);
  w.nearMeant = list('nearMeant', 2);
  // Below what nothing answers: what tells this library's searches from the other's, and from words that ask for nothing.
  const mine = [...at[1]!, ...at[2]!].map(({ r }) => r);
  const others = [...meant(library === 'foods' ? 'exercises' : 'foods', 'practice').map((x) => x.q), ...json<string[]>('data/search/off-topic.json')].map((q) => k.ready(q, w));
  let clear = -1;
  for (let least = 0.2; least <= 0.95; least += 0.025)
    for (let leastMeant = 0.2; leastMeant <= 0.95; leastMeant += 0.05) {
      const right = mine.filter((r) => r.best >= least || r.wish >= leastMeant).length / mine.length;
      const silent = others.filter((r) => r.best < least && r.wish < leastMeant).length / others.length;
      // An answer missed is a dead end; one too many is only a list nobody asked for.
      if (right >= 0.99 && right + silent > clear) [clear, w.least, w.leastMeant] = [right + silent, least, leastMeant];
    }
  return { w: rankWeightsSchema.parse(Object.fromEntries(Object.entries(w).map(([key, v]) => [key, Number(v.toPrecision(3))]))), best };
}

export function report(library: Library, last = false): Record<string, Score & { of: number; kinds: Record<string, string> }> {
  const k = kits[library]();
  return Object.fromEntries(
    Object.entries({ names: k.tested, meaning: meant(library, 'intent-test'), ...(last && { unseen: meant(library, 'intent-test-2') }) }).map(([set, all]) => {
      const ranked = all.map((x) => ({ x, got: k.ready(x.q, k.weights).rank(k.weights) }));
      const kinds = Object.fromEntries([...new Set(all.map((x) => x.kind!))].map((kind) => [kind, ranked.filter((r) => r.x.kind === kind)]).map(([kind, of]) => [kind, `${scored(k, of as Ranked).first}/${scored(k, of as Ranked).top3} of ${of!.length}`]));
      const s = scored(k, ranked);
      return [set, { ...s, right5: Math.round(s.right5 * 100) / 100, fine5: Math.round(s.fine5 * 100) / 100, broke5: Math.round(s.broke5 * 100) / 100, listed: Math.round(s.listed * 100) / 100, of: all.length, kinds }];
    }),
  );
}

async function main(): Promise<void> {
  const [what, rounds, seed] = process.argv.slice(2);
  if (what === 'exercises' || what === 'foods') {
    if (seed) console.log(JSON.stringify(fit(what, Number(rounds), Number(seed))));
    else {
      const climb = (n: number) => promisify(execFile)(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), what, rounds ?? '400', String(n)]).then(({ stdout }) => JSON.parse(stdout) as ReturnType<typeof fit>);
      const [top] = (await Promise.all([1, 2, 3].map(climb))).sort((a, b) => b.best - a.best);
      const { file } = kits[what]();
      const text = readFileSync(join(root, file), 'utf8');
      writeFileSync(join(root, file), text.replace(/"weights": \{[^}]*\}/, `"weights": ${JSON.stringify(top!.w)}`));
      console.log(what, top!.best.toFixed(3), JSON.stringify(top!.w), '\nnow: npm run search:fit -- report');
    }
  } else if (what === 'report') for (const l of ['exercises', 'foods'] as const) console.log(l, JSON.stringify(report(l, rounds === 'last'), null, 1));
  else throw new Error('search:fit -- exercises | foods | report [last]');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void main();
