import { router } from 'expo-router';
import { View } from 'react-native';
import { useFriends, useMuteFriend, useRemoveFriend } from '../../../../features/social/data';
import { nameOf } from '../../../../features/social/present';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { GhostButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { TextButton } from '../../../../ui/TextButton';
import { Body } from '../../../../ui/Text';

/** Your friends: mute one's posts (S4), or unfriend, quietly. */
export default function Friends() {
  const t = useTheme();
  const dialog = useDialog();
  const r = useFriends();
  const mute = useMuteFriend();
  const remove = useRemoveFriend();

  return (
    <Screen>
      <PageHeader eyebrow="Network" title="Friends" sub={r.data ? `${r.data.length} ${r.data.length === 1 ? 'friend' : 'friends'}` : undefined} />
      {r.data === undefined ? (
        r.isError ? <Body tone="danger">Couldn't load friends. {r.error.message}</Body> : <UserRowsSkeleton />
      ) : r.data.length === 0 ? (
        <View style={{ gap: t.space.md }}>
          <Body tone="muted">No friends yet.</Body>
          <GhostButton label="Find people" glyph="search" onPress={() => router.push('/social/search')} />
        </View>
      ) : (
        r.data.map((f) => (
          <UserRow
            key={f.id}
            user={f}
            detail={f.muted ? `@${f.username} · muted` : undefined}
            right={
              <View style={{ flexDirection: 'row', gap: t.space.sm }}>
                <TextButton label={f.muted ? 'Unmute' : 'Mute'} tone="muted" onPress={() => mute.mutate({ id: f.id, muted: !f.muted })} />
                <TextButton
                  label="Unfriend"
                  tone="muted"
                  onPress={async () => {
                    if (await dialog.confirm({ title: `Unfriend ${nameOf(f)}?`, message: "They aren't told.", confirmLabel: 'Unfriend', tone: 'danger' })) remove.mutate(f.id);
                  }}
                />
              </View>
            }
          />
        ))
      )}
    </Screen>
  );
}
