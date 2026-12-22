/**
 * Deleted accounts whose data is still to leave the phone (build spec §11): the account is marked here
 * (device storage) the moment it is deleted, and the user data host (data/userData.ts) deletes its
 * mirror `user-<id>.rel.db` and query cache `user-<id>.db` once they are closed, or at the next launch.
 */
import Storage from 'expo-sqlite/kv-store';

const KEY = 'forgotten-accounts';

const marked = (): string[] => {
  try {
    return JSON.parse(Storage.getItemSync(KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};

/** The account was deleted: its files on this phone are to go. */
export function forgetAccount(userId: string): void {
  const list = marked();
  if (!list.includes(userId)) Storage.setItemSync(KEY, JSON.stringify([...list, userId]));
}

/** The marked accounts, for the host: it removes one once its files are gone. */
export const forgottenAccounts = {
  list: (): readonly string[] => marked(),
  remove: (userId: string): void => Storage.setItemSync(KEY, JSON.stringify(marked().filter((id) => id !== userId))),
};
