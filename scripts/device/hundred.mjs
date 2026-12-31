/** Gives the made-up lifter a hundred templates on the LOCAL stack, one with a long name (routine-week.mjs). They signed up in seed.mjs, with one. */
import { LIFTER, LONG } from './lifter.mjs';
import { member } from './member.mjs';

const m = await member(LIFTER, 'token?grant_type=password');
const names = [LONG, ...Array.from({ length: 98 }, (_, i) => `Session ${i + 1}`)];
const sets = Array.from({ length: 3 }, () => ({ values: { load: 60, reps: 8 } }));
for (let i = 0; i < names.length; i += 20) await m.push(...names.slice(i, i + 20).map((name) => ['create_template', { name, exercises: [{ exerciseId: 'cat-bench', sets }] }]));
