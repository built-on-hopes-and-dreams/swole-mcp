import { SLEEP_TAGS, type CommandInput } from '@swole/shared';

const AUTOMATIC = new Set<string>(SLEEP_TAGS.filter((x) => x.automatic).map((x) => x.id));
type Stored = readonly { tagId: string; state: 'added' | 'removed' }[];

/** Tags on show that the app set from what was logged: automatic ones nobody added by hand. */
export const setByApp = (shown: readonly string[], stored: Stored) => new Set(shown.filter((x) => AUTOMATIC.has(x) && !stored.some((s) => s.tagId === x && s.state === 'added')));

/**
 * What makes a night's tags the ones `chosen`, from what it shows and stores now. The tags sent replace all that were added by hand, so each
 * of those is sent again; one the app set is left to it, and taken off by name. One taken off and wanted back is added by hand.
 */
export function tagChange(shown: readonly string[], stored: Stored, chosen: readonly string[]): Pick<CommandInput<'update_sleep'>, 'tags' | 'removeTags'> {
  const app = setByApp(shown, stored);
  const off = shown.filter((x) => AUTOMATIC.has(x) && !chosen.includes(x));
  return { tags: chosen.filter((x) => !app.has(x)), ...(off.length ? { removeTags: off } : {}) } as Pick<CommandInput<'update_sleep'>, 'tags' | 'removeTags'>;
}
