import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';
import type { AccountAdmin } from './account/routes.js';
import type { StorageRemover } from './jobs/worker.js';

/**
 * Supabase admin client (secret key). Only for Supabase's own admin APIs: Storage clean-up (old
 * avatars, a deleted account's folders) and Auth (OAuth grants, account deletion). Never for data:
 * every data query goes through Postgres as swole_api under RLS (build spec §4).
 */
export const supabaseAdmin = () => createClient(env.supabaseUrl, env.supabaseSecretKey);

/** Storage removal for the jobs worker: one file, or every file under a folder. */
export const supabaseStorageRemover =
  (client = supabaseAdmin): StorageRemover =>
  async (bucket, target) => {
    const storage = client().storage.from(bucket);
    if ('path' in target) {
      const { error } = await storage.remove([target.path]);
      if (error) throw new Error(error.message);
      return;
    }
    for (;;) {
      const { data, error } = await storage.list(target.prefix.replace(/\/$/, ''), { limit: 100 });
      if (error) throw new Error(error.message);
      if (!data?.length) return;
      const { error: rmError } = await storage.remove(data.map((f) => `${target.prefix.replace(/\/$/, '')}/${f.name}`));
      if (rmError) throw new Error(rmError.message);
      if (data.length < 100) return;
    }
  };

/** Deletes an account's sign-in (its sessions and OAuth grants go with it). One already gone counts as done. */
export const supabaseAccountAdmin = (client = supabaseAdmin): AccountAdmin => ({
  async deleteUser(id) {
    const { error } = await client().auth.admin.deleteUser(id);
    if (error && error.status !== 404) throw new Error(error.message);
  },
});
