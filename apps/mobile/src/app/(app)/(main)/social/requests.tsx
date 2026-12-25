import type { ComponentProps, ReactNode } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { askForFriendPushes } from '../../../../features/social/push';
import { useAnswerRequest, useCancelRequest, useRequests } from '../../../../features/social/data';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useAgo } from '../../../../ui/Ago';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';
import { TileGrid } from '../../../../ui/TileGrid';

/** Friend requests (S2): theirs to answer, yours still waiting. A decline is never announced. */
export default function Requests() {
  const t = useTheme();
  const r = useRequests();
  const answer = useAnswerRequest();
  const cancel = useCancelRequest();
  const d = r.data;

  return (
    <SocialScreen>
      <PageHeader eyebrow="Network" title="Friend requests" about="Requests expire after 30 days." />
      {d === undefined ? (
        r.isError ? <Body tone="danger">Couldn't load requests. {r.error.message}</Body> : <UserRowsSkeleton />
      ) : (
        <View style={{ gap: t.space.lg }}>
          <View>
            <Label>For you</Label>
            {d.incoming.length ? (
              d.incoming.map((x) => (
                <RequestRow
                  key={x.id}
                  user={x.from}
                  at={x.at}
                  right={
                    <View style={{ flexDirection: 'row', gap: t.space.sm }}>
                      <TextButton label="Accept" disabled={answer.isPending} onPress={() => answer.mutate({ id: x.id, accept: true, userId: x.from.id }, { onSuccess: () => void askForFriendPushes() })} />
                      <TextButton label="Decline" tone="muted" disabled={answer.isPending} onPress={() => answer.mutate({ id: x.id, accept: false, userId: x.from.id })} />
                    </View>
                  }
                />
              ))
            ) : (
              <Body tone="muted">No requests waiting.</Body>
            )}
          </View>
          <View>
            <Label>Sent</Label>
            {d.sent.length ? (
              d.sent.map((x) => (
                <RequestRow key={x.id} user={x.to} at={x.at} right={<TextButton label="Cancel" tone="muted" disabled={cancel.isPending} onPress={() => cancel.mutate({ id: x.id, userId: x.to.id })} />} />
              ))
            ) : (
              <Body tone="muted">You have no requests waiting on others.</Body>
            )}
          </View>
          <TileGrid
            tiles={[
              { key: 'friends', glyph: 'friends', title: 'Friends', onPress: () => router.push('/social/friends') },
              { key: 'search', glyph: 'search', title: 'Find people', onPress: () => router.push('/social/search') },
            ]}
          />
        </View>
      )}
    </SocialScreen>
  );
}

/** One request: who, and how long ago (its own clock, so the list never redraws each minute). */
function RequestRow({ user, at, right }: { user: ComponentProps<typeof UserRow>['user']; at: string; right: ReactNode }) {
  return <UserRow user={user} detail={`@${user.username} · ${useAgo(at)}`} right={right} />;
}
