import { useMemo, useState, type ComponentProps } from 'react';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SOCIAL_LIMITS, parseItemKey, type Comment, type FeedItem } from '@swole/shared';
import { useProfile } from '../../../../../features/profile/data';
import { planFromShared } from '../../../../../features/social/copy';
import { fetchCopySource, useAddComment, useCheer, useCheerers, useComments, useDeleteComment, useItem, useRemoveCheer, useReport } from '../../../../../features/social/data';
import { FeedCard, FeedSkeleton, PostSets } from '../../../../../features/social/FeedCard';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { BlockHead, RecapBlock } from '../../../../../features/workout/RecapParts';
import { useOwnPostWorkout } from '../../../../../features/social/ownPostWorkout';
import { ApiError } from '../../../../../api/client';
import { AgentRow } from '../../../../../features/live/AgentRow';
import { countOf, nameOf, sharedPlan } from '../../../../../features/social/present';
import { ReportSheet } from '../../../../../features/social/ReportSheet';
import { UserRow, UserRowsSkeleton } from '../../../../../features/social/UserRow';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useAgo } from '../../../../../ui/Ago';
import { useUserScope } from '../../../../../user/UserScope';
import { GhostButton } from '../../../../../ui/Button';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { Field } from '../../../../../ui/Field';
import { PageHeader } from '../../../../../ui/PageHeader';
import { SocialScreen } from '../../../../../features/social/SocialScreen';
import { TextButton } from '../../../../../ui/TextButton';
import { Body, Label } from '../../../../../ui/Text';

/** One post or workout (S2): cheers, comments, copy it as your template (S9), report it (S4). */
export default function Post() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const q = useItem(key);
  if (!parseItemKey(key ?? '')) return <Missing />;
  // The server saying it isn't there (or not for you) means the post is gone, even when the page
  // still holds it: it was removed or hidden while open. Any other failed read keeps what it showed.
  const refused = q.isError && q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404);
  if (q.data === undefined || refused)
    return (
      <SocialScreen>
        <PageHeader eyebrow="Network" title="Post" />
        {q.isError ? <Body tone="danger">This post isn't available. It may have been removed or its owner changed who can see it.</Body> : <FeedSkeleton />}
      </SocialScreen>
    );
  // While a read runs, what is on screen is older than any change that started it.
  return <PostBodyScreen item={q.data} drawnAt={q.isFetching ? 0 : q.dataUpdatedAt} />;
}

function Missing() {
  return (
    <SocialScreen>
      <PageHeader eyebrow="Network" title="Not found" sub="This link doesn't point to a post." />
    </SocialScreen>
  );
}

function PostBodyScreen({ item, drawnAt }: { item: FeedItem; drawnAt: number }) {
  const t = useTheme();
  const dialog = useDialog();
  const { units } = useProfile();
  const { userId, shares, library, templates, engine } = useUserScope();
  const cheer = useCheer();
  const comments = useComments(item.key);
  const add = useAddComment(item.key);
  const del = useDeleteComment(item.key);
  const report = useReport();
  const [text, setText] = useState('');
  const [copy, setCopy] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const mine = item.owner.id === userId;
  // Your own post: an agent's edit to what it shows lights it up, once the new version is drawn.
  const own = useOwnPostWorkout(item.ref, mine);
  const plan = useMemo(() => sharedPlan(item.workout), [item.workout]);
  const whole = !item.share || item.share.kind === 'workout';

  const send = () => {
    const body = text.trim();
    if (!body) return;
    add.mutate(body, { onSuccess: () => setText('') });
  };

  const copyAsTemplate = async () => {
    setCopy({ busy: true, error: null });
    try {
      const src = await fetchCopySource(item.key);
      const groupId = engine.uuid();
      const { plan } = await planFromShared(
        src.workout,
        src.exercises,
        {
          has: (id) => {
            const e = library.get(id);
            return e && !e.deleted ? { setTypes: e.setTypes } : undefined;
          },
          adopt: (doc) => library.adoptCustom(doc, { groupId }),
        },
        Crypto.randomUUID,
      );
      const tplId = await templates.fromPlan(plan, `${src.workout.name} (from ${nameOf(item.owner)})`, { groupId });
      setCopy({ busy: false, error: null });
      router.push({ pathname: '/workout/template/[id]', params: { id: tplId } });
    } catch (e) {
      setCopy({ busy: false, error: e instanceof Error ? e.message : "Couldn't copy it" });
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
    <SocialScreen>
      <PageHeader eyebrow="Network" title="Post" />
      {/* The cover as in the feed, then what the cover leaves out (ADR 0045): the muscles worked and,
          for a whole workout, every set. */}
      <AgentRow root="workouts" id={own?.id ?? null} only={own?.fields} drawnAt={drawnAt} style={{ gap: t.space.md }}>
        <FeedCard item={item} units={units} open={false} onCheer={(on) => cheer.mutate({ key: item.key, on })} />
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
      {item.cheers > 0 ? <Cheerers itemKey={item.key} count={item.cheers} owner={mine} /> : null}

      <View style={{ marginTop: t.space.lg, gap: t.space.sm }}>
        <Label>{comments.data ? countOf(comments.data.length, 'comment') : 'Comments'}</Label>
        {comments.data === undefined
          ? comments.isError
            ? <Body tone="danger">Couldn't load comments.</Body>
            : null
          : comments.data.map((c) => (
              <View key={c.id}>
                <CommentAuthor author={c.author} at={c.at} />
                <Body style={{ marginTop: t.space.xs }}>{c.body}</Body>
                <View style={{ flexDirection: 'row', gap: t.space.md }}>
                  {c.mine || mine ? <TextButton label="Delete" tone="muted" onPress={() => del.mutate(c.id)} /> : null}
                  {!c.mine ? <TextButton label="Report" tone="muted" onPress={() => reportThis(c)} /> : null}
                </View>
              </View>
            ))}
        <Field label="Add a comment" value={text} onChangeText={setText} maxLength={SOCIAL_LIMITS.commentMax} multiline error={add.isError ? add.error.message : null} />
        <GhostButton label={add.isPending ? 'Posting…' : 'Post comment'} disabled={!text.trim() || add.isPending} onPress={send} />
      </View>
    </SocialScreen>
  );
}

/**
 * Who cheered, opened on request. The owner can take a cheer off (cheers stay after unfriending
 * unless you remove them).
 */
function Cheerers({ itemKey, count, owner }: { itemKey: string; count: number; owner: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const q = useCheerers(itemKey, open);
  const remove = useRemoveCheer(itemKey);
  if (!open) return <TextButton label={`See who cheered (${count})`} glyph="cheer" onPress={() => setOpen(true)} />;
  return (
    <View style={{ marginTop: t.space.md }}>
      <Label>Cheers</Label>
      {q.data === undefined ? (
        q.isError ? <Body tone="danger">Couldn't load cheers.</Body> : <UserRowsSkeleton rows={Math.min(count, 3)} />
      ) : (
        q.data.map((u) => (
          <UserRow
            key={u.id}
            user={u}
            right={owner ? <TextButton label="Remove" tone="muted" disabled={remove.isPending} onPress={() => remove.mutate(u.id)} /> : undefined}
          />
        ))
      )}
    </View>
  );
}

/** Who wrote a comment and when; the time keeps its own clock, so the post never redraws each minute. */
function CommentAuthor({ author, at }: { author: ComponentProps<typeof UserRow>['user']; at: string }) {
  return <UserRow user={author} detail={useAgo(at)} />;
}
