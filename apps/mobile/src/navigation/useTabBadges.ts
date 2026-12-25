import { useSocialWaiting } from '../features/social/data';
import type { TabName } from './tabs';

/** What waits in each section, as the count on its button. One source per section that has one. */
export function useTabBadges(): Partial<Record<TabName, number>> {
  return { network: useSocialWaiting() };
}
