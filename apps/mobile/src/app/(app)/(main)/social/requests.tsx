import { router } from 'expo-router';
import { View } from 'react-native';
import { useAnswerRequest, useCancelRequest, useRequests } from '../../../../features/social/data';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { agoLabel } from '../../../../features/agents/present';
import { useNow } from '../../../../lib/useNow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';

/** Friend requests (S2): theirs to answer, yours still waiting. A decline is never announced. */
export default function Requests() {
  const t = useTheme();
  const now = useNow(60_000);
  const r = useRequests();
  const answer = useAnswerRequest();
  const cancel = useCancelRequest();
  const d = r.data;

  return (
    <Screen>
      <PageHeader eyebrow="Network" title="Friend requests" sub="Requests expire after 30 days." />
      {d === undefined ? (
        r.isError ? <Body tone="danger">Couldn't load requests. {r.error.message}</Body> : <UserRowsSkeleton />
      ) : (
        <View style={{ gap: t.space.lg }}>
          <View>
            <Label>For you</Label>
            {d.incoming.length ? (
              d.incoming.map((x) => (
                <UserRow
                  key={x.id}
                  user={x.from}
                  detail={`@${x.from.username} · ${agoLabel(x.at, now)}`}
                  right={
                    <View style={{ flexDirection: 'row', gap: t.space.sm }}>
                      <TextButton label="Accept" disabled={answer.isPending} onPress={() => answer.mutate({ id: x.id, accept: true })} />
                      <TextButton label="Decline" tone="muted" disabled={answer.isPending} onPress={() => answer.mutate({ id: x.id, accept: false })} />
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
                <UserRow key={x.id} user={x.to} detail={`@${x.to.username} · ${agoLabel(x.at, now)}`} right={<TextButton label="Cancel" tone="muted" disabled={cancel.isPending} onPress={() => cancel.mutate(x.id)} />} />
              ))
            ) : (
              <Body tone="muted">You have no requests waiting on others.</Body>
            )}
          </View>
          <NavList>
            <NavRow label="Your friends" onPress={() => router.push('/social/friends')} />
            <NavRow label="Find people" onPress={() => router.push('/social/search')} />
          </NavList>
        </View>
      )}
    </Screen>
  );
}
