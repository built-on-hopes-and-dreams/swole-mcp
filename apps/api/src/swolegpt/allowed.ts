import { z } from 'zod';

/**
 * Who may bring a SwoleGPT account over (ADR 0117): SWOLEGPT_ALLOWED, read once when the server starts. `*` is everyone,
 * account ids (Supabase user ids, commas between) are those alone, empty is nobody.
 */
export type Allowed = 'everyone' | ReadonlySet<string>;

export const isAllowed = (allowed: Allowed, account: string) => allowed === 'everyone' || allowed.has(account);
export const isAnyoneAllowed = (allowed: Allowed) => allowed === 'everyone' || allowed.size > 0;

/** Throws on anything else, and names the entry by its place alone: the message goes to the log, and who is on the list doesn't. */
export function allowedFrom(text: string): Allowed {
  const all = text.trim();
  if (all === '') return new Set();
  if (all === '*') return 'everyone';
  return new Set(
    all.split(',').map((entry, i, { length }) => {
      const id = z.uuid().safeParse(entry.trim().toLowerCase());
      if (!id.success) throw new Error(`SWOLEGPT_ALLOWED: entry ${i + 1} of ${length} is not an account id. Give account ids with commas between, * alone for everyone, or nothing for nobody. An email address is not an account id.`);
      return id.data;
    }),
  );
}

/** What the server refuses to start with: a list or an address that can't be read, or a list with nowhere to bring records from. */
export function requireSwoleGpt(text: string, address: string): void {
  const allowed = allowedFrom(text);
  if (address) {
    const url = URL.parse(address);
    const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1';
    if (!url || url.origin !== address || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) throw new Error('SWOLEGPT_URL must be an https address with nothing after the host, such as https://api.example.com (http only on this computer).');
  } else if (isAnyoneAllowed(allowed)) throw new Error('SWOLEGPT_ALLOWED lets someone in, but SWOLEGPT_URL is not set: there is nowhere to bring records over from.');
}
