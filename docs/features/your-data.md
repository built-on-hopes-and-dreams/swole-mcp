# Your data: export and account deletion

**Status:** done (branch claude/relational-schema; needs a device check of the share sheet)
**Owner area:** mobile, api, shared, db

## What
Under Profile → Your data the user takes a copy of everything (one zip through the share sheet) or deletes their account, which removes every row, file and the sign-in, on every device (build spec §11; X-7, DPDP).

## Where
- mobile: `app/(app)/(main)/profile/data.tsx` (the screen), `features/account/export.ts` (CSV per table, RN-free), `share.ts` (photos, zip file, expo-sharing), `delete.ts`, `lib/zip.ts` (stored zip), `data/forget.ts` (a deleted account's files leave the phone), `api/client.ts` (401 `account_deleted`)
- api: `account/routes.ts` (`POST /v1/account/delete`, `accountExists`, `accountGone`), `supabase.ts` (`supabaseAccountAdmin`), `sync/routes.ts` (register, pull, snapshot answer 401 `account_deleted`), `jobs/worker.ts` (`delete_storage`)
- shared: `auth.ts` (`deleteAccountRequestSchema`, `DELETE_ACCOUNT_WORD`, `ACCOUNT_DELETED`)
- db: `app.delete_account()` in the baseline (purge flag, storage jobs, owned rows children first, then the account)

## Decisions
- Export is generic over the registry: every `OWNED_TABLES` entry, in rank order, with the columns of `schema.gen.ts`; a new table is exported with no code. Lifestyle adds `catalogue-foods.csv` (the catalogue foods the log names, at the revision used, with source and licence) and `this-phone/` (the health store's Not imported list and import runs, kept only on the phone). It syncs first and refuses while changes wait or the sync fails, so the copy is the server's truth.
- Body photos are downloaded from the private bucket by signed link (the phone keeps no copies in phase 1); one that can't be had is counted and said.
- One stored zip (no compression library): CSVs and JPEGs gain little from deflate.
- Deletion order: rows in one unit of work, then the Auth user (sessions and OAuth grants). A repeat after a failed second step skips the first, so the call is safe to retry.
- Confirmation: the username typed out (or the word "delete" with no username), then a final dialog.

## Gotchas
- Access tokens are verified locally (JWKS), so a deleted account's token still verifies until it expires: sync answers 401 `account_deleted` from the missing `app.accounts` row, and the phone forgets the account then signs out.
- A database file can't be deleted while open: `forgetAccount` marks the account in device storage (on this phone's delete, and on a 401 `account_deleted`); the user data host never opens a marked account (its leases get `AccountDeletedError`), and the sign-out that follows makes it close the files and delete them before the close resolves (ADR 0058), or the root layout does on the next launch. The mark ends once the files are gone: at the next launch, or when the account signs in again here (the server's 401 can be brief, as during a cutover), which opens a new, empty mirror from the server.
- The zip stays in the cache until the next export (the receiving app may read it after the sheet closes).
- Tests: `apps/api/src/account/account-sql.test.ts`, `apps/mobile/src/features/account/export.test.ts`, `src/lib/zip.test.ts`.
