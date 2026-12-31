import { FeedItems } from '../../../../features/social/FeedItems';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { useFeed, useSocialRefresh, useSocialWaiting } from '../../../../features/social/data';
import { FeedSkeleton } from '../../../../features/social/FeedCard';
import { WeekCard } from '../../../../features/social/WeekCard';
import { askForNotificationsOnce } from '../../../../features/notifications/permission';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { RoundButton } from '../../../../ui/RoundButton';
import { SearchButton } from '../../../../ui/SearchField';
import { TabScreen } from '../../../../ui/TabScreen';
import { Body } from '../../../../ui/Text';
import { whyFailed } from '../../../../ui/notice/notSaved';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Network (ADR 0029, 0076): search, the heart with what waits for you, and the QR code in one row; this week's board;
 * then friends' posts and workouts, newest first.
 */
export default function Network() {
  const { engine } = useUserScope();
  // Asked here too: someone who only receives requests never does what else asks (ADR 0105).
  useFocusEffect(useCallback(() => askForNotificationsOnce(engine, 'network'), [engine]));
  const refresh = useSocialRefresh();
  return (
    <TabScreen tab="network" refresh={refresh} top={<Top />}>
      <Feed />
    </TabScreen>
  );
}

function Top() {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, marginBottom: t.space.md }}>
      <SearchButton label="Search friends" onPress={() => router.push('/social/search')} />
      <RoundButton glyph="activity" accessibilityLabel="Activity" count={useSocialWaiting()} onPress={() => router.push('/social/activity')} />
      <RoundButton glyph="qr" accessibilityLabel="QR code" onPress={() => router.push('/social/qr')} />
    </View>
  );
}

function Feed() {
  const t = useTheme();
  const { units } = useProfile();
  const feed = useFeed();
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <View style={{ gap: t.space.md }}>
      <WeekCard />
      {feed.data === undefined ? (
        feed.isError ? (
          <Body tone="danger" accessibilityLiveRegion="polite">Couldn't load posts. {whyFailed(feed.error)}</Body>
        ) : (
          <FeedSkeleton />
        )
      ) : items.length === 0 ? (
        <View style={{ gap: t.space.md, marginTop: t.space.md }}>
          <Body tone="muted" style={{ textAlign: 'center' }}>No posts yet</Body>
          <GhostButton label="Find friends" glyph="search" onPress={() => router.push('/social/search')} />
        </View>
      ) : (
        <FeedItems items={items} units={units} more={feed} />
      )}
    </View>
  );
}
