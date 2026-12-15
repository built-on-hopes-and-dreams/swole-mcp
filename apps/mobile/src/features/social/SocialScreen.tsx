import type { ComponentProps } from 'react';
import { Screen } from '../../ui/Screen';
import { useSocialRefresh } from './data';

/** A social screen: the kit Screen with pull-down refresh of the friends data it shows (design: refresh on open, pull-down and foreground). */
export function SocialScreen(props: Omit<ComponentProps<typeof Screen>, 'refresh'>) {
  const refresh = useSocialRefresh();
  return <Screen {...props} refresh={refresh} />;
}
