import { SWOLEGPT_RETURN_PATH } from '@swole/shared';

const OWN = /^(?:swole:\/\/)?\/*(?:profile\/)?swolegpt(?:[/?#]|$)/;
const RETURN = new RegExp(`^(?:swole://)?/*${SWOLEGPT_RETURN_PATH}(?=[?#]|$)`);

/**
 * Where a link of the import leads (app/+native-intent.tsx): a route, null for nowhere, undefined for a link that isn't
 * its own (a friend's name can hold the word). The one link that leads to it is SwoleGPT's sign-in coming back, when the
 * phone closed the app meanwhile (`initial`): the import finishes it, if it is open to them (`OnlyIfOpen`). Otherwise the
 * browser session that waits for it has it.
 */
export function importLink(path: string, initial: boolean): string | null | undefined {
  if (!OWN.test(path)) return undefined;
  if (!initial) return null;
  return RETURN.test(path) ? path.replace(RETURN, '/profile/swolegpt') : '/';
}
