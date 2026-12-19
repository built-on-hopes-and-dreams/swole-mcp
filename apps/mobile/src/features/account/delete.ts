/**
 * Deleting the account (build spec §11): the server deletes every row, the storage folders and the
 * sign-in; then this phone forgets the account's data and signs out. The account's other devices
 * hear 401 `account_deleted` on their next call and do the same.
 */
import { deleteAccountResponseSchema } from '@swole/shared';
import { api, json } from '../../api/client';
import { signOut } from '../../auth/session';
import { forgetAccount } from '../../data/forget';

export async function deleteAccount(userId: string, confirm: string): Promise<void> {
  await api('/v1/account/delete', deleteAccountResponseSchema, json('POST', { confirm }));
  forgetAccount(userId);
  await signOut();
}
