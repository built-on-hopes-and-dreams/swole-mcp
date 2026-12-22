/**
 * Accounts whose data leaves this phone (build spec §11, ADR 0058): an account is marked here (device
 * storage) when it is deleted on this phone, or when the server answers 401 `account_deleted` (deleted
 * from another device; the server also says so while its account rows are briefly missing, as during
 * a database cutover, which keeps the sign-in). A mark always comes with a sign-out.
 *
 * The user data host (data/userData.ts) never opens a marked account's data, and deletes its mirror
 * `user-<id>.rel.db` and query cache `user-<id>.db` once they are closed, or at the next launch. The
 * mark ends only once those files are gone: when the account signs in again on this phone (proof that
 * it exists; a deleted account can't), so it opens a new, empty mirror that syncs from the server; or
 * at the next launch. So the list holds only accounts marked since the last launch.
 */
import Storage from 'expo-sqlite/kv-store';

const KEY = 'forgotten-accounts';

const marked = (): string[] => JSON.parse(Storage.getItemSync(KEY) ?? '[]') as string[];

/** The account is gone: its data on this phone is not opened again while marked, and its files are to go. */
export function forgetAccount(userId: string): void {
  const list = marked();
  if (!list.includes(userId)) Storage.setItemSync(KEY, JSON.stringify([...list, userId]));
}

/** The marked accounts, for the host, which ends a mark once the account's files are gone. */
export const forgottenAccounts = {
  list: (): readonly string[] => marked(),
  remove: (userId: string): void => {
    const list = marked();
    if (list.includes(userId)) Storage.setItemSync(KEY, JSON.stringify(list.filter((id) => id !== userId)));
  },
};
