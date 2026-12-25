import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SEX_LABELS, VIEW_AS, VIEW_AS_LABELS, formatSI, measurementUnit, fromSI, perfMetric, UNITS, type ProfileView, type Sex, type ViewAs } from '@swole/shared';
import { useProfile } from '../../../../../features/profile/data';
import { perfValueText } from '../../../../../features/performance/present';
import {
  useBlock,
  useCheer,
  useFriendsOf,
  useMuteFriend,
  useProfileAchievements,
  useProfileItems,
  useProfileRecords,
  useProfileView,
  useRemoveFriend,
  useReport,
} from '../../../../../features/social/data';
import { FeedCard, FeedSkeleton } from '../../../../../features/social/FeedCard';
import { RelationButton } from '../../../../../features/social/RelationButton';
import { ReportSheet } from '../../../../../features/social/ReportSheet';
import { AccountMark, ShareStatus } from '../../../../../features/social/ShareStatus';
import { UserRow, UserRowsSkeleton } from '../../../../../features/social/UserRow';
import { AUDIENCE_GLYPHS, VIEW_AS_GLYPHS, nameOf } from '../../../../../features/social/present';
import { Glyph, useTheme } from '../../../../../theme/ThemeProvider';
import { Avatar, PersonName } from '../../../../../ui/Avatar';
import { GhostButton } from '../../../../../ui/Button';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { SocialScreen } from '../../../../../features/social/SocialScreen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { Tabs } from '../../../../../ui/Tabs';
import { IconButton } from '../../../../../ui/IconButton';
import { TextButton } from '../../../../../ui/TextButton';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { Body, Display, Label } from '../../../../../ui/Text';

type Tab = 'activity' | 'records' | 'achievements' | 'friends';

/**
 * Someone's profile (S3): who they are, what they let you see, and what you can do with them.
 * A private account shows only its header to people who aren't friends. It opens like every pushed
 * screen, with Back at the top (ADR 0045). Your own shows its share status as each audience's mark
 * and the sections it sees; the corner menu previews it as a friend or the public (S7).
 */
export default function UserProfile() {
  const t = useTheme();
  const { username } = useLocalSearchParams<{ username: string }>();
  // S7: on your own profile you can look at it as a friend or as the public would see it.
  const [as, setAs] = useState<ViewAs | null>(null);
  const q = useProfileView(username, as);
  const p = q.data;

  if (p === undefined)
    return (
      <SocialScreen title={`@${username}`}>
        {q.isError ? (
          <Body tone="danger">
            {q.error.message === 'Not found' || ('status' in q.error && q.error.status === 404) ? 'No one has that username.' : `Couldn't load this profile. ${q.error.message}`}
          </Body>
        ) : (
          <View accessibilityLabel="Loading profile" style={{ gap: t.space.md }}>
            <Skeleton width="35%" height={16} />
            <FeedSkeleton />
          </View>
        )}
      </SocialScreen>
    );
  return <ProfileBody p={p} as={as} setAs={setAs} />;
}

function ProfileBody({ p, as, setAs }: { p: ProfileView; as: ViewAs | null; setAs: (as: ViewAs | null) => void }) {
  const t = useTheme();
  const dialog = useDialog();
  const { units } = useProfile();
  const u = p.user;
  // While previewing, the server answers as that viewer, so actions stay hidden: it's still you.
  const own = u.relationship === 'self' || as !== null;
  const tabs = (
    [
      // Activity holds shares (each with its own audience) as well as workouts, so it opens with the profile.
      p.open && { key: 'activity', label: 'Activity' },
      p.can.records && { key: 'records', label: 'PRs' },
      p.can.achievements && { key: 'achievements', label: 'Achievements' },
      p.can.friendsList && { key: 'friends', label: 'Friends' },
    ] as const
  ).filter((x): x is { key: Tab; label: string } => !!x);
  const [tab, setTab] = useState<Tab | null>(null);
  const current = tab && tabs.some((x) => x.key === tab) ? tab : (tabs[0]?.key ?? null);
  const mute = useMuteFriend();
  const remove = useRemoveFriend();
  const block = useBlock();
  const report = useReport();

  // On your own profile the same corner holds the S7 preview and the way to the settings.
  const mine = () =>
    dialog.sheet((close) => (
      <View style={{ gap: t.space.md }}>
        <Display size={24}>Your profile</Display>
        {VIEW_AS.map((v) => (
          <GhostButton key={v} label={`See it ${VIEW_AS_LABELS[v].toLowerCase()}`} glyph={VIEW_AS_GLYPHS[v]} onPress={() => close(() => setAs(v))} />
        ))}
        <GhostButton label="Privacy and who sees what" glyph="lock" onPress={() => close(() => router.push('/social/privacy'))} />
        <GhostButton label="Cancel" onPress={() => close()} />
      </View>
    ));

  const more = () =>
    dialog.sheet((close) => (
      <View style={{ gap: t.space.md }}>
        <Display size={24}>{nameOf(u)}</Display>
        {u.relationship === 'friends' ? (
          <>
            <GhostButton label={p.muted ? 'Show their posts in your feed' : 'Mute their posts'} onPress={() => close(() => mute.mutate({ id: u.id, muted: !p.muted }))} />
            <GhostButton
              label="Unfriend"
              onPress={() =>
                close(async () => {
                  if (await dialog.confirm({ title: `Unfriend ${nameOf(u)}?`, message: "You'll stop seeing each other's friends-only posts. They aren't told.", confirmLabel: 'Unfriend', tone: 'danger' })) remove.mutate(u.id);
                })
              }
            />
          </>
        ) : null}
        <GhostButton
          label="Block"
          tone="danger"
          onPress={() =>
            close(async () => {
              const yes = await dialog.confirm({
                title: `Block ${nameOf(u)}?`,
                message: "You won't see each other anywhere in Swole, and you stop being friends. They aren't told.",
                confirmLabel: 'Block',
                tone: 'danger',
              });
              if (yes) block.mutate(u.id, { onSuccess: () => router.back() });
            })
          }
        />
        <GhostButton
          label="Report"
          tone="danger"
          onPress={() =>
            close(() =>
              dialog.sheet((c) => <ReportSheet who={nameOf(u)} what={nameOf(u)} onSend={(r) => report.mutateAsync({ userId: u.id, item: null, commentId: null, ...r })} close={c} />),
            )
          }
        />
        <GhostButton label="Cancel" onPress={() => close()} />
      </View>
    ));

  return (
    <SocialScreen
      title={own ? 'Your public profile' : nameOf(u)}
      action={as !== null ? null : own ? <IconButton glyph="more" accessibilityLabel="Preview and privacy" onPress={mine} /> : <IconButton glyph="more" accessibilityLabel="More" onPress={more} />}
    >
      <View style={{ alignItems: 'center', gap: t.space.xs, marginBottom: t.space.lg }}>
        <Avatar uri={u.avatarUrl} size={96} />
        <PersonName>{nameOf(u)}</PersonName>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: t.space.sm }}>
          <Label>@{u.username}</Label>
          <AccountMark account={p.account} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            <Glyph name={AUDIENCE_GLYPHS.friends} size={t.type.kickerGlyph} color={t.colors.inkMuted} />
            <Label>
              {p.friendsCount} {p.friendsCount === 1 ? 'friend' : 'friends'}
            </Label>
          </View>
          {p.muted ? <Label>Muted</Label> : null}
        </View>
      </View>
      <View style={{ gap: t.space.sm }}>
        {as !== null ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.lg, backgroundColor: t.colors.accentSoft }}
          >
            <Glyph name={VIEW_AS_GLYPHS[as]} size={t.type.kickerGlyph} color={t.colors.accent} />
            <Body weight="700" style={{ flex: 1 }}>
              Seeing your profile {VIEW_AS_LABELS[as].toLowerCase()}
            </Body>
            <TextButton label="Back to you" onPress={() => setAs(null)} />
          </View>
        ) : null}
        {p.bio ? <Body>{p.bio}</Body> : null}
        {own ? (
          as === null ? <ShareStatus /> : null
        ) : u.relationship === 'friends' ? null : (
          <RelationButton user={u} />
        )}
        {p.body ? (
          <Label>
            {[
              p.body.bodyMassKg != null ? formatSI(units.body_mass, p.body.bodyMassKg) : null,
              p.body.statureM != null ? formatSI(measurementUnit('height', units), p.body.statureM) : null,
              p.body.sex ? SEX_LABELS[p.body.sex as Sex] : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Label>
        ) : null}
        {p.stats?.length ? <WeekStats stats={p.stats} /> : null}
      </View>

      {!p.open ? (
        <Body tone="muted" style={{ marginTop: t.space.xl }}>
          This account is private. Once you're friends you'll see what they share with friends.
        </Body>
      ) : current ? (
        <View style={{ marginTop: t.space.lg, gap: t.space.md }}>
          {tabs.length > 1 ? <Tabs tabs={tabs} value={current} onChange={setTab} /> : null}
          {current === 'activity' ? <Activity username={u.username} as={as} /> : null}
          {current === 'records' ? <Records p={p} as={as} /> : null}
          {current === 'achievements' ? <Achievements username={u.username} as={as} /> : null}
          {current === 'friends' ? <Friends username={u.username} as={as} /> : null}
        </View>
      ) : (
        <Body tone="muted" style={{ marginTop: t.space.xl }}>
          {own ? "You don't share anything here yet." : "They don't share anything with you yet."}
        </Body>
      )}
    </SocialScreen>
  );

  function WeekStats({ stats }: { stats: NonNullable<ProfileView['stats']> }) {
    const last = stats[stats.length - 1]!;
    const loadUnit = units.load;
    return (
      <Label>
        This week: {last.sessions} {last.sessions === 1 ? 'workout' : 'workouts'} · {last.sets} sets · {Math.round(fromSI(loadUnit, last.volumeKg)).toLocaleString('en')} {UNITS[loadUnit].symbol}
      </Label>
    );
  }
}

function Activity({ username, as }: { username: string; as: ViewAs | null }) {
  const t = useTheme();
  const { units } = useProfile();
  const items = useProfileItems(username, true, as);
  const cheer = useCheer();
  const list = items.data?.pages.flatMap((x) => x.items) ?? [];
  if (items.data === undefined) return items.isError ? <Body tone="danger">Couldn't load workouts. {items.error.message}</Body> : <FeedSkeleton />;
  if (!list.length) return <Body tone="muted">No workouts to show yet.</Body>;
  return (
    <View style={{ gap: t.space.md }}>
      {list.map((i) => (
        <FeedCard key={i.key} item={i} units={units} onCheer={(on) => cheer.mutate({ key: i.key, on })} />
      ))}
      {items.hasNextPage ? (
        <GhostButton label={items.isFetchingNextPage ? 'Loading…' : 'Show older'} disabled={items.isFetchingNextPage} onPress={() => void items.fetchNextPage()} />
      ) : null}
    </View>
  );
}

function Records({ p, as }: { p: ProfileView; as: ViewAs | null }) {
  const t = useTheme();
  const { units } = useProfile();
  const r = useProfileRecords(p.user.username, true, as);
  if (r.data === undefined) return r.isError ? <Body tone="danger">Couldn't load PRs. {r.error.message}</Body> : <UserRowsSkeleton />;
  if (!r.data.length) return <Body tone="muted">No PRs to show yet.</Body>;
  // One row per exercise, its records on a line; tap to compare with yours (S10) when you're friends.
  const byExercise = new Map<string, { name: string; lines: string[] }>();
  for (const b of r.data) {
    const row = byExercise.get(b.exerciseId) ?? byExercise.set(b.exerciseId, { name: b.exerciseName, lines: [] }).get(b.exerciseId)!;
    row.lines.push(`${perfMetric(b.kind)?.short ?? b.kind} ${perfValueText(b.kind, b.value, units)}`);
  }
  const compare = p.user.relationship === 'friends' && as === null;
  return (
    <NavList>
      {[...byExercise].map(([id, row]) => (
        <NavRow
          key={id}
          title={row.name}
          detail={row.lines.join(' · ')}
          hint={compare ? 'Compare with yours' : undefined}
          onPress={compare ? () => router.push({ pathname: '/social/compare', params: { username: p.user.username, exerciseId: id } }) : undefined}
        />
      ))}
    </NavList>
  );
}

function Achievements({ username, as }: { username: string; as: ViewAs | null }) {
  const r = useProfileAchievements(username, true, as);
  if (r.data === undefined) return r.isError ? <Body tone="danger">Couldn't load achievements.</Body> : <UserRowsSkeleton rows={1} />;
  if (!r.data.length) return <Body tone="muted">No achievements yet</Body>;
  return (
    <View>
      {r.data.map((a) => (
        <Body key={a.id}>{a.title}</Body>
      ))}
    </View>
  );
}

function Friends({ username, as }: { username: string; as: ViewAs | null }) {
  const r = useFriendsOf(username, true, as);
  if (r.data === undefined) return r.isError ? <Body tone="danger">Couldn't load friends.</Body> : <UserRowsSkeleton />;
  if (!r.data.length) return <Body tone="muted">No friends to show.</Body>;
  return (
    <NavList>
      {r.data.map((f) => (
        <UserRow key={f.id} user={f} />
      ))}
    </NavList>
  );
}
