/**
 * A deleted account's data leaves the phone (build spec §11): its mirror `user-<id>.rel.db` and its
 * query cache `user-<id>.db`. The account is marked first (device storage), so a file still open when
 * the account goes is deleted once it closes, or on the next launch.
 */
import RNBlobUtil from 'react-native-blob-util';
import Storage from 'expo-sqlite/kv-store';
import { defaultDatabaseDirectory, deleteDatabaseSync } from 'expo-sqlite';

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

export const isForgotten = (userId: string): boolean => marked().includes(userId);

/** Deletes the files of every marked account that isn't open (`open`); an account leaves the list once its files are gone. */
export async function deleteForgotten(open: ReadonlySet<string> = new Set()): Promise<void> {
  const dir = String(defaultDatabaseDirectory).replace(/^file:\/\//, '');
  const left: string[] = [];
  const seen = marked();
  for (const id of seen) {
    if (open.has(id)) {
      left.push(id);
      continue;
    }
    try {
      for (const name of [`user-${id}.rel.db`, `user-${id}.db`]) if (await RNBlobUtil.fs.exists(`${dir}/${name}`)) deleteDatabaseSync(name);
    } catch (e) {
      console.warn('[account] could not delete the data of a deleted account yet:', e);
      left.push(id);
    }
  }
  // An account marked while this ran stays marked.
  Storage.setItemSync(KEY, JSON.stringify([...left, ...marked().filter((id) => !seen.includes(id))]));
}
