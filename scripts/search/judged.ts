// What every item of a library was judged to be (data/search/<library>/traits.json), and how the app's files carry it (ADR 0118).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packTraits, searchReaderSchema, textWords, unpackTraits } from '@swole/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const READERS = { exercises: 'apps/mobile/src/features/exercises/search-reader.json', foods: 'apps/mobile/src/features/diet/food-reader.json' } as const;
type Library = keyof typeof READERS;
const fileOf = (library: Library) => join(root, 'data/search', library, 'traits.json');

/** Every search that the report measures: nothing that fits or trains may hold one (train.py leaves the same ones out). */
export function measuredSearches(library: Library): ReadonlySet<string> {
  const named = { exercises: 'data/exercises/searches/test.json', foods: 'data/foods/searches-test.json' }[library];
  const of = (path: string) => (JSON.parse(readFileSync(join(root, path), 'utf8')) as { q: string }[]).map((x) => plainSearch(x.q));
  return new Set([`data/search/${library}/intent-test.json`, `data/search/${library}/intent-test-2.json`, named].flatMap(of));
}
export const plainSearch = (q: string): string => textWords(q).join(' ');

/** An answer of the language model about one item. */
export interface Judged {
  has: string[];
}
interface Traits {
  /** What can be asked for beyond the library's own columns, and when an item has it. */
  traits: Record<string, string>;
  has: Record<string, string[]>;
}
export const packedFor = (library: Library): Traits => JSON.parse(readFileSync(fileOf(library), 'utf8')) as Traits;

/** Takes new answers in, drops items that are gone, and gives each item's traits as the app's file carries them. */
export function addJudged(library: Library, answers: Readonly<Record<string, Judged>>, ids: readonly string[]): (id: string) => string {
  const { traits, has } = packedFor(library);
  const order = Object.keys(traits);
  for (const [id, a] of Object.entries(answers)) {
    const unknown = a.has.filter((t) => !(t in traits));
    if (unknown.length) throw new Error(`${id}: no such trait: ${unknown.join(', ')}`);
    has[id] = [...new Set(a.has)].sort((x, y) => order.indexOf(x) - order.indexOf(y));
  }
  const live = new Set(ids);
  const rows = Object.entries(has).filter(([id]) => live.has(id)).sort(([a], [b]) => (a < b ? -1 : 1));
  writeFileSync(fileOf(library), `{\n"traits": ${JSON.stringify(traits, null, 1)},\n"has": {\n${rows.map(([id, h]) => `${JSON.stringify(id)}: ${JSON.stringify(h)}`).join(',\n')}\n}\n}\n`);
  return (id) => packTraits((has[id] ?? []).map((t) => order.indexOf(t)));
}

/** The reader in the app is whole and speaks of the same traits, in the same order, as the app's file and what was judged. */
export function checkReader(library: Library, rows: Readonly<Record<string, { has: string }>>): void {
  const reader = searchReaderSchema.parse(JSON.parse(readFileSync(join(root, READERS[library]), 'utf8')));
  const { traits, has } = packedFor(library);
  const order = Object.keys(traits);
  if (order.some((t, i) => reader.traits[i] !== t)) throw new Error(`${READERS[library]} was trained for other traits (scripts/search/train.py)`);
  for (const [id, row] of Object.entries(rows)) {
    const packed = unpackTraits(row.has).map((i) => order[i]);
    if (packed.join() !== (has[id] ?? []).join()) throw new Error(`${id}: the app's file says ${packed.join(', ')}, and it was judged ${(has[id] ?? []).join(', ')}`);
  }
}
