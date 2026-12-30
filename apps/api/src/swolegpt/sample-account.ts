/** A whole made-up account, for the import's tests. */
import type { z } from 'zod';
import { accountSchema, type OldAccount } from './input.js';
import { oneOfEachId, sample, type Random } from './sample.js';

export function accountFrom(r: Random): OldAccount {
  const some = <K extends Exclude<keyof OldAccount, 'account'>>(k: K) => {
    const [draft, saved] = (accountSchema.shape[k] as unknown as z.ZodArray<z.ZodUnion<[z.ZodType, z.ZodType]>>).element.options;
    return oneOfEachId(Array.from({ length: r.upTo(4) }, () => sample(r.chance(0.05) ? draft : saved, r) as { id: string })) as unknown as OldAccount[K];
  };
  return { account: 'old-1', workouts: some('workouts'), templates: some('templates'), routines: some('routines'), exercises: some('exercises'), foodLog: some('foodLog'), meals: some('meals'), weights: some('weights') };
}
