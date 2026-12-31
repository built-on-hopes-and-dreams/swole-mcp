import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useDialog } from '../../ui/dialog/DialogHost';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useCheerers, useRemoveCheer } from './data';
import { countOf } from './present';
import { UserRow, UserRowsSkeleton } from './UserRow';

/** Opens who cheered a post: what holding any cheer button does (ADR 0108). */
export function useCheerersSheet(itemKey: string, count: number, owner: boolean) {
  const dialog = useDialog();
  const client = useQueryClient();
  return () =>
    dialog.sheet((close) => (
      // A sheet is drawn at the app's root, outside the signed-in part: what it reads comes along.
      <QueryClientProvider client={client}>
        <Cheerers itemKey={itemKey} count={count} owner={owner} close={close} />
      </QueryClientProvider>
    ));
}

/**
 * How many cheered and who, for whoever may see the post: at once with the number, then the people. A tap opens a person's profile. The
 * post's owner can take a cheer off (cheers stay after unfriending unless you remove them).
 */
export function Cheerers({ itemKey, count, owner, close }: { itemKey: string; count: number; owner: boolean; close: (after?: () => void) => void }) {
  const t = useTheme();
  const q = useCheerers(itemKey);
  const remove = useRemoveCheer(itemKey);
  const now = q.data?.length ?? count;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="Cheers" glyph="cheer" title={now ? countOf(now, 'cheer') : 'No cheers yet'} />
      {q.data === undefined ? (
        q.isError ? <Body tone="danger">Couldn't load who cheered.</Body> : <UserRowsSkeleton rows={Math.min(count, 3)} />
      ) : (
        <View>
          {q.data.map((u) => (
            <UserRow
              key={u.id}
              user={u}
              onPress={() => close(() => router.push({ pathname: '/social/u/[username]', params: { username: u.username } }))}
              right={owner ? <TextButton label="Remove" tone="muted" disabled={remove.isPending} onPress={() => remove.mutate(u.id)} /> : undefined}
            />
          ))}
        </View>
      )}
    </View>
  );
}
