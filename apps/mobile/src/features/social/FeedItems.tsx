import type { ResolvedUnits } from '@swole/shared';
import { GhostButton } from '../../ui/Button';
import { FeedCard } from './FeedCard';
import { useCheer } from './data';
import type { ComponentProps } from 'react';

type Item = ComponentProps<typeof FeedCard>['item'];

/** Posts, newest first, and the older ones behind a button. */
export function FeedItems({ items, units, more }: { items: readonly Item[]; units: ResolvedUnits; more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  const cheer = useCheer();
  return (
    <>
      {items.map((i) => (
        <FeedCard key={i.key} item={i} units={units} onCheer={(on) => cheer.mutate({ key: i.key, on })} />
      ))}
      {more.hasNextPage ? <GhostButton label={more.isFetchingNextPage ? 'Loading…' : 'Show older'} disabled={more.isFetchingNextPage} onPress={() => void more.fetchNextPage()} /> : null}
    </>
  );
}
