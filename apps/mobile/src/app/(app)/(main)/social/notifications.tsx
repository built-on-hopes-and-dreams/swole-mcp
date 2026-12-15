import { useEffect } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { NotificationItem } from '@swole/shared';
import { agoLabel } from '../../../../features/agents/present';
import { useAnswerTag, useMarkRead, useNotifications } from '../../../../features/social/data';
import { notificationTarget, notificationText } from '../../../../features/social/present';
import { UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useNow } from '../../../../lib/useNow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Avatar } from '../../../../ui/Avatar';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { TextButton } from '../../../../ui/TextButton';
import { Body, Label } from '../../../../ui/Text';

/** Everything friends did that concerns you (S15), newest first. Opening the list marks it read. */
export default function Notifications() {
  const t = useTheme();
  const now = useNow(60_000);
  const q = useNotifications();
  const read = useMarkRead();
  const tag = useAnswerTag();
  const unread = q.data?.unread ?? 0;
  useEffect(() => {
    if (unread) read.mutate(undefined);
  }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (n: NotificationItem) => {
    const to = notificationTarget(n);
    if (to.kind === 'requests') router.push('/social/requests');
    else if (to.kind === 'item') router.push({ pathname: '/social/post/[key]', params: { key: to.key } });
    else router.push({ pathname: '/social/u/[username]', params: { username: to.username } });
  };

  return (
    <SocialScreen>
      <PageHeader eyebrow="Network" title="Notifications" />
      {q.data === undefined ? (
        q.isError ? <Body tone="danger">Couldn't load notifications. {q.error.message}</Body> : <UserRowsSkeleton rows={4} />
      ) : q.data.items.length === 0 ? (
        <Body tone="muted">Nothing yet. Requests, cheers and comments show up here.</Body>
      ) : (
        q.data.items.map((n) => (
          <View key={n.id} style={{ paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line, gap: t.space.xs }}>
            <Pressable onPress={() => open(n)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
              <Avatar uri={n.actor.avatarUrl} size={36} />
              <View style={{ flex: 1 }}>
                <Body weight={n.read ? '400' : '700'}>{notificationText(n)}</Body>
                <Label>{agoLabel(n.at, now)}</Label>
              </View>
            </Pressable>
            {n.kind === 'tag' && n.tagId && n.tagStatus === 'pending' ? (
              <View style={{ flexDirection: 'row', gap: t.space.md, paddingLeft: 36 + t.space.md }}>
                <TextButton label="Show on my profile" disabled={tag.isPending} onPress={() => tag.mutate({ id: n.tagId!, accept: true })} />
                <TextButton label="No thanks" tone="muted" disabled={tag.isPending} onPress={() => tag.mutate({ id: n.tagId!, accept: false })} />
              </View>
            ) : n.kind === 'tag' && n.tagStatus && n.tagStatus !== 'pending' ? (
              <Label style={{ paddingLeft: 36 + t.space.md }}>{n.tagStatus === 'accepted' ? 'On your profile' : 'Not on your profile'}</Label>
            ) : null}
          </View>
        ))
      )}
    </SocialScreen>
  );
}
