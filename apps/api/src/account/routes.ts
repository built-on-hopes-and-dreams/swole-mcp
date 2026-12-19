// Account deletion (build spec §11, X-7 / DPDP). The order matters: the rows go first, in one unit of
// work as the user's own app (`app.delete_account` sets the purge flag, queues the storage folders'
// removal for the jobs worker and deletes every owned, social, grant and sync row), then the sign-in
// (Supabase Auth admin: sessions and OAuth grants). A retry after a failed second step skips the first,
// so the call is safe to repeat. Other devices of the account get 401 `account_deleted` from sync.
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { ACCOUNT_DELETED, DELETE_ACCOUNT_WORD, deleteAccountRequestSchema, type ApiError, type DeleteAccountResponse } from '@swole/shared';
import type { Db } from '../db/client.js';
import { appActor, begin, readUnit, type Sql } from '../db/unit.js';

/** Supabase Auth's admin side: deleting the sign-in removes its sessions and OAuth grants. */
export interface AccountAdmin {
  deleteUser(id: string): Promise<void>;
}

/** Whether the account still has its rows (false once deleted: its devices sign out). */
export async function accountExists(sql: Sql, owner: string): Promise<boolean> {
  const [a] = await sql`select 1 from app.accounts where id = ${owner}`;
  return !!a;
}

/** The 401 a deleted account's devices get: the phone signs out and deletes the account's data. */
export const accountGone = (reply: FastifyReply) =>
  reply.code(401).send({ error: 'unauthorized', code: ACCOUNT_DELETED, message: 'This account was deleted.' } satisfies ApiError);

export const accountRoutes =
  (db: () => Db, admin: AccountAdmin): FastifyPluginAsync =>
  async (app) => {
    app.post('/v1/account/delete', async (req, reply): Promise<DeleteAccountResponse | void> => {
      const p = deleteAccountRequestSchema.safeParse(req.body ?? {});
      if (!p.success) return reply.code(400).send({ error: 'bad_request', code: 'invalid', message: p.error.issues[0]?.message ?? 'Invalid request' } satisfies ApiError);
      const user = req.auth.claims.sub;
      const a = appActor(user);
      const state = await readUnit(db(), a, async (sql) => {
        if (!(await accountExists(sql, user))) return { exists: false, username: null };
        const [pr] = await sql<{ username: string | null }[]>`select username from app.profiles where owner_id = ${user}`;
        return { exists: true, username: pr?.username ?? null };
      });
      if (state.exists) {
        const expected = state.username ?? DELETE_ACCOUNT_WORD;
        if (p.data.confirm.toLowerCase() !== expected.toLowerCase())
          return reply.code(400).send({ error: 'bad_request', code: 'confirm_mismatch', message: `Type ${state.username ? 'your username' : `"${DELETE_ACCOUNT_WORD}"`} to delete your account.` } satisfies ApiError);
        // No change set of its own: app.delete_account locks every owner's counter it writes under, in owner order.
        await db().begin(async (sql) => {
          await begin(sql, a, null);
          await sql`select app.delete_account()`;
        });
      }
      await admin.deleteUser(user);
      req.log.info({ user }, 'account deleted');
      return { deleted: true };
    });
  };
