// What lifters type for each catalogue exercise and what each one is, written ahead of time by a large language model that read the
// whole library (ADR 0118). Nothing here is a hand-made word list: the model writes, this file checks and packs.
//   1. npm run catalog:searches -- todo /tmp/todo.json     the exercises with nothing written yet, or renamed since, and the brief
//   2. a strong language model answers it: {"<id>": {"names": [...], "use": 1..5, "has": ["<trait>", ...]}}
//   3. npm run catalog:searches -- add /tmp/answers.json   checks and packs them
//   4. after more than a few: scripts/search/train.py, then npm run search:fit
// `npm run catalog:check` (in npm test) fails while an exercise of the catalogue has nothing written, so a release can't forget them.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { textWords, titlesHash, type Exercise } from '@swole/shared';
import { librarySearchesSchema, type LibrarySearches } from '../../apps/mobile/src/features/exercises/search.ts';
import { addJudged, checkReader, packedFor, type Judged } from '../search/judged.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SNAPSHOT = join(root, 'apps/mobile/src/features/exercises/catalog-snapshot.json');
export const SEARCHES = join(root, 'apps/mobile/src/features/exercises/catalog-searches.json');
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const library = () => json<{ exercises: Exercise[] }>(SNAPSHOT).exercises;
const packed = (): LibrarySearches => librarySearchesSchema.parse(json(SEARCHES));
/** Exercises whose names changed since, or that are new. */
export const staleSearches = (s: LibrarySearches, items: readonly { id: string; name: string; aliases: readonly string[] }[]): string[] => items.filter((e) => s.rows[e.id]?.of !== titlesHash(e)).map((e) => e.id);

const BRIEF = `For every exercise write how lifters would search for THAT exercise, from your own knowledge of the gym.
"names": 3 to 10 short lowercase phrases: its other names, the shorthand and initials lifters use, how it is said in the gym.
Leave out its own name and aliases, and misspellings. Only phrases for which it would be a right first answer; rare ones can have 1 to 3.
"use": 1 to 5, how commonly lifters do it (5: nearly every programme has it). "has": every trait of "traits" that is true of it.
Answer as JSON: {"<id>": {"names": [], "use": n, "has": []}}.`;

// ── the commands ──────────────────────────────────────────────────────────────

const write = (s: LibrarySearches) =>
  writeFileSync(SEARCHES, `{\n"weights": ${JSON.stringify(s.weights)},\n"rows": {\n${Object.entries(s.rows).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n}\n`);

function main(command: string | undefined, path: string | undefined): void {
  const exercises = library();
  const now = packed();
  const todo = new Set(staleSearches(now, exercises));
  if (command === 'todo' && path) {
    const { traits } = packedFor('exercises');
    writeFileSync(path, JSON.stringify({ brief: BRIEF, traits, exercises: exercises.filter((e) => todo.has(e.id)).map(({ id, name, aliases, equipment, movementPattern, description }) => ({ id, name, aliases, equipment, movementPattern, description })) }, null, 1));
    console.log(`${todo.size} exercises to write searches for, in ${path}`);
  } else if (command === 'add' && path) {
    const answers = json<Record<string, { names: string[]; use: number } & Judged>>(path);
    const has = addJudged('exercises', answers, exercises.map((e) => e.id));
    const rows: LibrarySearches['rows'] = {};
    for (const e of exercises) {
      const a = answers[e.id];
      const own = new Set([e.name, ...e.aliases].map((n) => textWords(n).join(' ')));
      const names = a && [...new Set(a.names.map((n) => textWords(n).join(' ')))].filter((n) => n && !own.has(n));
      if (a && names) rows[e.id] = { of: titlesHash(e), names, use: a.use, has: has(e.id) };
      else if (now.rows[e.id]) rows[e.id] = { ...now.rows[e.id]!, has: has(e.id) };
    }
    write(librarySearchesSchema.parse({ weights: now.weights, rows }));
    console.log(`written for ${Object.keys(rows).length} of ${exercises.length} exercises; npm run search:fit -- report says how search does now`);
  } else if (command === 'check') {
    if (todo.size) throw new Error(`${todo.size} exercises have no searches written for them, or changed since (npm run catalog:searches -- todo): ${[...todo].slice(0, 8).join(', ')}`);
    checkReader('exercises', now.rows);
    console.log(`searches written for all ${exercises.length} exercises`);
  } else throw new Error('catalog:searches -- todo <file> | add <file> | check');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv[2], process.argv[3]);
