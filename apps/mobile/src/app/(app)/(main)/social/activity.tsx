import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { NotificationItem, RequestsResponse } from '@swole/shared';
import { useAnswerRequest, useAnswerTag, useCancelRequest, useMarkRead, useNotifications, useRequests } from '../../../../features/social/data';
import { activityOf, nameOf, notificationAction, notificationTarget } from '../../../../features/social/present';
import { askForFriendPushes } from '../../../../features/social/push';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { UserRow, UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useOnline } from '../../../../lib/useOnline';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useAgo } from '../../../../ui/Ago';
import { Avatar } from '../../../../ui/Avatar';
import { GhostButton } from '../../../../ui/Button';
import { Card, CardActions } from '../../../../ui/Card';
import { GroupRow } from '../../../../ui/FormGroup';
import { Heading, Section } from '../../../../ui/Section';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';

/**
 * Behind Network's heart (S2, S15, ADR 0076): requests waiting for your answer, then everything friends did that
 * concerns you, newest first, then the requests you sent. Opening it marks what friends did as read; a request waits
 * until it is answered.
 */
export default function Activity() {
  const t = useTheme();
  const q = useNotifications();
  const r = useRequests();
  const read = useMarkRead();
  // Once the newest are here, so nothing that came in a moment ago is marked before it is shown.
  const unread = q.isFetching ? 0 : (q.data?.unread ?? 0);
  const items = q.data ? activityOf(q.data.items) : [];
  // What was new when it was seen here stays marked until you leave.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!unread) return;
    setFresh((was) => new Set([...was, ...items.filter((n) => !n.read).map((n) => n.id)]));
    read.mutate(undefined);
  }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const isNew = (n: NotificationItem) => !n.read || fresh.has(n.id);
  const parts = [
    { title: 'New', items: items.filter(isNew) },
    { title: 'Earlier', items: items.filter((n) => !isNew(n)) },
  ].filter((p) => p.items.length);

  const incoming = r.data?.incoming ?? [];
  const sent = r.data?.sent ?? [];
  return (
    <SocialScreen title="Activity">
      <View style={{ gap: t.space.lg }}>
        {r.data === undefined && r.isError ? <Body tone="danger">Couldn't load friend requests. {r.error.message}</Body> : null}
        {incoming.length ? (
          <View style={{ gap: t.space.sm }}>
            <Heading title="Friend requests" />
            {incoming.map((x) => (
              <Request key={x.id} request={x} />
            ))}
          </View>
        ) : null}
        {q.data === undefined ? q.isError ? <Body tone="danger">Couldn't load what friends did. {q.error.message}</Body> : <UserRowsSkeleton rows={4} /> : null}
        {parts.map((p) => (
          <Section key={p.title} title={p.title}>
            {p.items.map((n) => (
              <Row key={n.id} n={n} />
            ))}
          </Section>
        ))}
        {!q.data || !r.data || incoming.length || parts.length ? null : <Body tone="muted" style={{ textAlign: 'center' }}>Nothing yet</Body>}
        {sent.length ? (
          <Section title="Requests you sent">
            {sent.map((x) => (
              <Sent key={x.id} request={x} />
            ))}
          </Section>
        ) : null}
      </View>
    </SocialScreen>
  );
}

/** Someone who wants to be friends, with the two answers. A decline is never announced. */
function Request({ request: x }: { request: RequestsResponse['incoming'][number] }) {
  const t = useTheme();
  const answer = useAnswerRequest();
  const online = useOnline();
  const off = answer.isPending || !online;
  return (
    <Card>
      <UserRow user={x.from} detail={`@${x.from.username} · ${useAgo(x.at)}`} focus />
      {!online ? <Label>Needs a connection</Label> : answer.isError ? <Label tone="danger">{answer.error.message}</Label> : null}
      <CardActions>
        <GhostButton label="Decline" style={{ flex: 1 }} disabled={off} onPress={() => answer.mutate({ id: x.id, accept: false, userId: x.from.id })} />
        <GhostButton label="Accept" tone="accent" solid style={{ flex: 1 }} disabled={off} onPress={() => answer.mutate({ id: x.id, accept: true, userId: x.from.id }, { onSuccess: () => void askForFriendPushes() })} />
      </CardActions>
    </Card>
  );
}

function Sent({ request: x }: { request: RequestsResponse['sent'][number] }) {
  const cancel = useCancelRequest();
  return <UserRow user={x.to} detail={`@${x.to.username} · ${useAgo(x.at)}`} right={<TextButton label="Cancel" tone="muted" disabled={cancel.isPending} onPress={() => cancel.mutate({ id: x.id, userId: x.to.id })} />} />;
}

/** One thing a friend did: who, large, and what. */
function Row({ n }: { n: NotificationItem }) {
  const t = useTheme();
  const tag = useAnswerTag();
  const ago = useAgo(n.at);
  const open = () => {
    const to = notificationTarget(n);
    if (to.kind === 'item') router.push({ pathname: '/social/post/[key]', params: { key: to.key } });
    else router.push({ pathname: '/social/u/[username]', params: { username: to.username } });
  };
  const indent = { paddingLeft: 40 + t.space.md };
  return (
    <GroupRow>
      <Pressable onPress={open} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.md, opacity: pressed ? 0.7 : 1 })}>
        <Avatar uri={n.actor.avatarUrl} size={40} />
        <View style={{ flex: 1 }}>
          <Body weight="700" numberOfLines={1}>{nameOf(n.actor)}</Body>
          <Label>{`${notificationAction(n)} · ${ago}`}</Label>
        </View>
      </Pressable>
      {n.kind === 'tag' && n.item && n.tagStatus === 'pending' ? (
        <View style={{ flexDirection: 'row', gap: t.space.md, ...indent }}>
          <TextButton label="Show on my profile" disabled={tag.isPending} onPress={() => tag.mutate({ id: n.item!, accept: true })} />
          <TextButton label="No thanks" tone="muted" disabled={tag.isPending} onPress={() => tag.mutate({ id: n.item!, accept: false })} />
        </View>
      ) : n.kind === 'tag' && n.tagStatus && n.tagStatus !== 'pending' ? (
        <Label style={indent}>{n.tagStatus === 'accepted' ? 'On your profile' : 'Not on your profile'}</Label>
      ) : null}
    </GroupRow>
  );
}
