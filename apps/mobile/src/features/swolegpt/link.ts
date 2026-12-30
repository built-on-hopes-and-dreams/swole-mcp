import { SWOLEGPT_RETURN_PATH } from '@swole/shared';

const OWN = /^(?:swole:\/\/)?\/*(?:profile\/)?swolegpt(?:[/?#]|$)/;
const RETURN = new RegExp(`^(?:swole://)?/*${SWOLEGPT_RETURN_PATH}(?=[?#]|$)`);

/**
 * Where a link of the import leads (app/+native-intent.tsx): a route, null for nowhere, undefined for a link that isn't
 * its own (a friend's name can hold the word). While the import is closed, none leads to it. SwoleGPT's sign-in comes back
 * to the browser session that waits for it; when the phone closed the app meanwhile (`initial`), the import finishes it.
 */
export function importLink(path: string, initial: boolean, open: boolean): string | null | undefined {
  if (!OWN.test(path)) return undefined;
  if (!open) return initial ? '/' : null;
  if (!RETURN.test(path)) return path;
  return initial ? path.replace(RETURN, '/profile/swolegpt') : null;
}
