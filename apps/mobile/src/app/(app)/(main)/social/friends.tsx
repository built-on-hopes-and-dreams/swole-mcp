import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useBlock, useFriends, useMuteFriend, useRemoveFriend } from '../../../../features/social/data';
import { nameOf } from '../../../../features/social/present';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { GhostButton } from '../../../../ui/Button';
import { PageNote } from '../../../../ui/PageNote';
import { SearchField } from '../../../../ui/SearchField';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { TextButton } from '../../../../ui/TextButton';
import { NavList } from '../../../../ui/NavRow';
import { Body } from '../../../../ui/Text';
import { whyFailed } from '../../../../ui/notice/notSaved';

/** Your friends, searchable: mute one's posts (S3), unfriend quietly, or block (S4). */
export default function Friends() {
  const t = useTheme();
  const dialog = useDialog();
  const r = useFriends();
  const mute = useMuteFriend();
  const remove = useRemoveFriend();
  const block = useBlock();
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const shown = r.data?.filter((f) => !term || f.username.includes(term) || (f.displayName ?? '').toLowerCase().includes(term));

  return (
    <SocialScreen title="Friends">
      <PageNote>{r.data?.length ? `${r.data.length} ${r.data.length === 1 ? 'friend' : 'friends'}` : undefined}</PageNote>
      {r.data === undefined ? (
        r.isError ? <Body tone="danger">Couldn't load friends. {whyFailed(r.error)}</Body> : <UserRowsSkeleton />
      ) : r.data.length === 0 ? (
        <View style={{ gap: t.space.md }}>
          <Body tone="muted">No friends yet</Body>
          <GhostButton label="Find people" glyph="search" onPress={() => router.push('/social/search')} />
        </View>
      ) : (
        <View style={{ gap: t.space.md }}>
        <SearchField value={q} onChangeText={setQ} placeholder="Search your friends" accessibilityLabel="Search your friends" />
        {shown!.length === 0 ? <Body tone="muted">No friend matches “{q.trim()}”</Body> : null}
        {shown!.length ? (
        <NavList>
        {shown!.map((f) => (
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
                <TextButton
                  label="Block"
                  tone="muted"
                  onPress={async () => {
                    if (await dialog.confirm({ title: `Block ${nameOf(f)}?`, message: "You stop being friends and can't find each other. They aren't told.", confirmLabel: 'Block', tone: 'danger' }))
                      block.mutate(f.id);
                  }}
                />
              </View>
            }
          />
        ))}
        </NavList>
        ) : null}
        </View>
      )}
    </SocialScreen>
  );
}
