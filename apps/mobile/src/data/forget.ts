/**
 * Accounts deleted on this phone (build spec §11, ADR 0058): an account is marked here (device
 * storage) the moment it is deleted, and stays marked. The user data host (data/userData.ts) never
 * opens a marked account's data again, and deletes its mirror `user-<id>.rel.db` and query cache
 * `user-<id>.db` once they are closed, or at the next launch. A deleted account never signs in again,
 * so the list grows by one id per account deleted here.
 */
import Storage from 'expo-sqlite/kv-store';

const KEY = 'forgotten-accounts';

const marked = (): string[] => JSON.parse(Storage.getItemSync(KEY) ?? '[]') as string[];

/** The account was deleted: its data on this phone is never opened again, and its files are to go. */
export function forgetAccount(userId: string): void {
  const list = marked();
  if (!list.includes(userId)) Storage.setItemSync(KEY, JSON.stringify([...list, userId]));
}

/** The accounts deleted on this phone, for the host. */
export const forgottenAccounts = {
  list: (): readonly string[] => marked(),
};
