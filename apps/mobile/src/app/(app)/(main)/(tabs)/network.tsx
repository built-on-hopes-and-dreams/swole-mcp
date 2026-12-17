import { router } from 'expo-router';
import { View } from 'react-native';
import { useFeed, useNotifications, useRequests, useCheer } from '../../../../features/social/data';
import { FeedCard, FeedSkeleton } from '../../../../features/social/FeedCard';
import { useProfile } from '../../../../features/profile/data';
import { useNow } from '../../../../lib/useNow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { IconAction } from '../../../../ui/IconAction';
import { TabHeader } from '../../../../ui/TabHeader';
import { TabBody } from '../../../../ui/TabSkeleton';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Body } from '../../../../ui/Text';

/**
 * Network: friends' posts and workouts, newest first (ADR 0029). Everything social starts here:
 * finding people, requests, notifications, the QR code, the weekly board and privacy.
 */
export default function Network() {
  return (
    <SocialScreen>
      <TabHeader kicker="Network" title="Friends" sub="See how your friends are training, and cheer them on." />
      <TabBody tab="network">
        <Feed />
      </TabBody>
    </SocialScreen>
  );
}

/** The ways in to everything social, then the feed. */
function Feed() {
  const t = useTheme();
  const now = useNow(60_000);
  const { units } = useProfile();
  const feed = useFeed();
  const incoming = useRequests().data?.incoming.length ?? 0;
  const unread = useNotifications().data?.unread ?? 0;
  const cheer = useCheer();
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, marginBottom: t.space.md }}>
        <IconAction glyph="search" label="Find people" onPress={() => router.push('/social/search')} />
        <IconAction glyph="person.add" label="Friend requests" badge={incoming ? String(incoming) : undefined} onPress={() => router.push('/social/requests')} />
        <IconAction glyph="bell" label="Notifications" badge={unread ? String(unread) : undefined} onPress={() => router.push('/social/notifications')} />
        <IconAction glyph="qr" label="My QR code" onPress={() => router.push('/social/qr')} />
        <IconAction glyph="trophy" label="This week's board" onPress={() => router.push('/social/leaderboard')} />
        <IconAction glyph="lock" label="Privacy" onPress={() => router.push('/social/privacy')} />
      </View>

      {feed.data === undefined ? (
        feed.isError ? (
          <Body tone="danger" accessibilityLiveRegion="polite">Couldn't load posts. {feed.error.message}</Body>
        ) : (
          <FeedSkeleton />
        )
      ) : items.length === 0 ? (
        <View style={{ gap: t.space.md, marginTop: t.space.md }}>
          <Body tone="muted">Nothing here yet. Posts and workouts your friends share show up here.</Body>
          <GhostButton label="Find friends" glyph="search" onPress={() => router.push('/social/search')} />
          <GhostButton label="Show my QR code" glyph="qr" onPress={() => router.push('/social/qr')} />
        </View>
      ) : (
        <View>
          {items.map((i) => (
            <FeedCard key={i.key} item={i} units={units} now={now} onCheer={(on) => cheer.mutate({ key: i.key, on })} />
          ))}
          {feed.hasNextPage ? (
            <GhostButton label={feed.isFetchingNextPage ? 'Loading…' : 'Show older'} disabled={feed.isFetchingNextPage} onPress={() => void feed.fetchNextPage()} style={{ marginTop: t.space.md }} />
          ) : null}
        </View>
      )}
    </>
  );
}
