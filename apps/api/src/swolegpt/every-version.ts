/**
 * Checks the import against SwoleGPT itself (docs/features/swolegpt-import.md): for every commit of a clone of it, made-up
 * records are drawn from that commit's own schemas, the ones it checked with before it saved, and each has to convert.
 *   node --conditions=@swole/source --import tsx apps/api/src/swolegpt/every-version.ts <clone of swole-gpt> [part of parts, e.g. 1/4]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { z } from 'zod';
import { plainName, type Setting } from './common.js';
import { convert } from './convert.js';
import { NOW, oneOfEachId, randomFrom, sample } from './sample.js';

const [clone, part = '1/1'] = process.argv.slice(2);
if (!clone) throw new Error('say where the clone of swole-gpt is');
const [mine, parts] = part.split('/').map(Number) as [number, number];
const git = (...args: string[]) => execFileSync('git', ['-C', clone, ...args], { maxBuffer: 1 << 28 });
const all = git('rev-list', '--all', '--reverse').toString().trim().split('\n');

/** The list each of its schemas filled. One that a version does not have was not saved by it. */
const SCHEMAS = {
  workouts: 'workoutSessionSchema',
  templates: 'workoutTemplateSchema',
  routines: 'routineSchema',
  exercises: 'exerciseCatalogItemSchema',
  foodLog: 'foodLogEntrySchema',
  meals: 'customMealSchema',
  weights: 'lifestyleSampleSchema',
} as const;
/** Its lists have the same names in Swole; what is not in them is made again from the record. */
const setting: Setting = {
  owner: '00000000-0000-4000-8000-000000000001',
  timeZone: 'Asia/Kolkata',
  now: NOW,
  exercise: (id) => (id.startsWith('cat-') ? { id, name: plainName(id), metrics: ['load', 'reps'], setTypes: ['main'], bodyFraction: 0 } : null),
  exercisesNamed: () => [],
  food: () => null,
  meals: { breakfast: { id: 'b', usualTime: '08:00' }, lunch: { id: 'l', usualTime: null }, dinner: { id: 'd', usualTime: '20:30' }, snacks: { id: 's', usualTime: '17:00' } },
  weightSource: 's',
  templateNames: [],
};

const root = mkdtempSync(join(tmpdir(), 'swole-gpt-'));
symlinkSync(resolve('node_modules'), join(root, 'node_modules'));
const tried: Record<string, number> = {};
let versions = 0;
for (const [i, commit] of all.entries()) {
  if (i % parts !== mine - 1) continue;
  const at = join(root, commit.slice(0, 7));
  mkdirSync(at);
  execFileSync('tar', ['x', '-C', at], { input: git('archive', commit, 'packages/domain/src') });
  writeFileSync(join(at, 'package.json'), '{"type":"module"}');
  const domain = (await import(pathToFileURL(join(at, 'packages/domain/src/index.ts')).href)) as Record<string, z.ZodType | undefined>;
  for (const [list, name] of Object.entries(SCHEMAS)) {
    const schema = domain[name];
    // Before October 3 only the shared list had exercises: people could not have their own.
    if (!schema || (list === 'exercises' && !domain.exerciseRecordSchema)) continue;
    for (let seed = 1; seed <= 150; seed++) {
      const r = randomFrom(seed * 1000 + i);
      const records = oneOfEachId([sample(schema, r), sample(schema, r)] as { id: string }[]);
      const account = { account: 'old', workouts: [], templates: [], routines: [], exercises: [], foodLog: [], meals: [], weights: [], [list]: records };
      const c = convert(account, setting);
      if (!c.ok) throw new Error(`${commit.slice(0, 7)} ${list}: ${JSON.stringify(c.problems.slice(0, 3))} in ${JSON.stringify(records).slice(0, 600)}`);
      tried[list] = (tried[list] ?? 0) + records.length;
    }
  }
  versions++;
}
console.log(`${versions} versions of SwoleGPT: everything they could save converts.`, tried);
