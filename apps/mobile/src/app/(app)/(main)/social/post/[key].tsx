import { useMemo, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { parseItemKey, type Comment, type FeedItem } from '@swole/shared';
import { useProfile } from '../../../../../features/profile/data';
import { planFromShared } from '../../../../../features/social/copy';
import { fetchCopySource, useCheer, useItem, useReport } from '../../../../../features/social/data';
import { Comments } from '../../../../../features/social/Comments';
import { FeedCard, FeedSkeleton, PostSets } from '../../../../../features/social/FeedCard';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { BlockHead, RecapBlock } from '../../../../../features/workout/RecapParts';
import { useOwnPostWorkout } from '../../../../../features/social/ownPostWorkout';
import { ApiError } from '../../../../../api/request';
import { AgentRow } from '../../../../../features/live/AgentRow';
import { nameOf, sharedPlan } from '../../../../../features/social/present';
import { ReportSheet } from '../../../../../features/social/ReportSheet';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../../user/UserScope';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { PageNote } from '../../../../../ui/PageNote';
import { SocialScreen } from '../../../../../features/social/SocialScreen';
import { TextButton } from '../../../../../ui/TextButton';
import { Body } from '../../../../../ui/Text';
import { failed } from '../../../../../ui/notice/notSaved';

/** One post or workout (S2): cheers, comments, copy it as your template (S9), report it (S4). */
export default function Post() {
  // `write`: opened by a post's comment button, to write one.
  const { key, write } = useLocalSearchParams<{ key: string; write?: string }>();
  const q = useItem(key);
  if (!parseItemKey(key ?? '')) return <Missing />;
  // The server saying it isn't there (or not for you) means the post is gone, even when the page
  // still holds it: it was removed or hidden while open. Any other failed read keeps what it showed.
  const refused = q.isError && q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404);
  if (q.data === undefined || refused)
    return (
      <SocialScreen title="Post">
        {q.isError ? <Body tone="danger">This post isn't available. It may have been removed or its owner changed who can see it.</Body> : <FeedSkeleton />}
      </SocialScreen>
    );
  // While a read runs, what is on screen is older than any change that started it.
  return <PostBodyScreen item={q.data} write={!!write} drawnAt={q.isFetching ? 0 : q.dataUpdatedAt} />;
}

function Missing() {
  return (
    <SocialScreen title="Post not found">
      <PageNote>This link doesn't point to a post.</PageNote>
    </SocialScreen>
  );
}

function PostBodyScreen({ item, drawnAt, write }: { item: FeedItem; drawnAt: number; write: boolean }) {
  const t = useTheme();
  const dialog = useDialog();
  const { units } = useProfile();
  const { userId, shares, library, templates, engine } = useUserScope();
  const cheer = useCheer();
  const report = useReport();
  const [copy, setCopy] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const mine = item.owner.id === userId;
  // Your own post: an agent's edit to what it shows lights it up, once the new version is drawn.
  const own = useOwnPostWorkout(item.ref, mine);
  const plan = useMemo(() => sharedPlan(item.workout), [item.workout]);
  const whole = !item.share || item.share.kind === 'workout';

  const copyAsTemplate = async () => {
    setCopy({ busy: true, error: null });
    try {
      const src = await fetchCopySource(item.key);
      const has = (id: string) => {
        const e = library.get(id);
        return e && !e.deleted ? { setTypes: e.setTypes } : undefined;
      };
      const { plan, adopt } = planFromShared(src.workout, src.exercises, has, { uuid: Crypto.randomUUID, changeId: () => engine.uuid() });
      // The friend's exercises and the template land together or not at all.
      const tplId = await templates.fromPlan(plan, `${src.workout.name} (from ${nameOf(item.owner)})`, adopt);
      setCopy({ busy: false, error: null });
      router.push({ pathname: '/workout/template/[id]', params: { id: tplId } });
    } catch (e) {
      setCopy({ busy: false, error: failed('copying a workout', e) });
    }
  };

  const reportThis = (c?: Comment) =>
    dialog.sheet((close) => (
      <ReportSheet
        who={nameOf(c ? c.author : item.owner)}
        what={c ? 'this comment' : 'this post'}
        onSend={(r) => report.mutateAsync({ userId: (c ? c.author : item.owner).id, item: item.ref, commentId: c?.id ?? null, ...r })}
        close={close}
      />
    ));

  return (
    <SocialScreen title="Post">
      {/* The cover as in the feed, then what the cover leaves out (ADR 0045): the muscles worked and,
          for a whole workout, every set. */}
      <AgentRow root="workouts" id={own?.id ?? null} only={own?.fields} drawnAt={drawnAt} style={{ gap: t.space.md }}>
        <FeedCard item={item} units={units} opened onCheer={(on) => cheer.mutate({ key: item.key, on })} />
        <MuscleSummary workout={plan} bodyMassKg={null} />
        {whole ? (
          <RecapBlock index={0} fresh={false}>
            <BlockHead glyph="layers" text="Every set" />
            <PostSets workout={item.workout} units={units} />
          </RecapBlock>
        ) : null}
      </AgentRow>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md, marginTop: t.space.sm }}>
        {!mine ? <TextButton label={copy.busy ? 'Copying…' : 'Copy as my template'} glyph="plus" disabled={copy.busy} onPress={() => void copyAsTemplate()} /> : null}
        {mine && item.ref.kind === 'share' ? (
          <TextButton
            label="Unshare"
            tone="muted"
            onPress={async () => {
              if (await dialog.confirm({ title: 'Unshare this post?', message: 'Its cheers and comments go with it.', confirmLabel: 'Unshare', tone: 'danger' })) {
                shares.remove(item.ref.id);
                router.back();
              }
            }}
          />
        ) : null}
        {!mine ? <TextButton label="Report" tone="muted" onPress={() => reportThis()} /> : null}
      </View>
      {copy.error ? <Body tone="danger">{copy.error}</Body> : null}

      <View style={{ marginTop: t.space.lg }}>
        <Comments itemKey={item.key} mine={mine} write={write} onReport={reportThis} />
      </View>
    </SocialScreen>
  );
}
