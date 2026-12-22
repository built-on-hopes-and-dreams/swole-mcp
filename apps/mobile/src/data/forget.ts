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
 *
 * Each mark is a new generation (data/forgottenAccounts.ts), also for an account marked already: a
 * readmission or launch deletion under way ends only the mark it began with, and a sign-in readmits
 * only the mark it answered, so a 401 that comes meanwhile is never lost.
 */
import Storage from 'expo-sqlite/kv-store';
import { createForgottenAccounts } from './forgottenAccounts';

/** The marks, for the user data host. */
export const forgottenAccounts = createForgottenAccounts(Storage);

/** The account is gone: its data on this phone is not opened again while marked, and its files are to go. */
export const forgetAccount = (userId: string): void => forgottenAccounts.mark(userId);
