import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SOCIAL_LIMITS, parseItemKey, type Comment, type FeedItem } from '@swole/shared';
import { agoLabel } from '../../../../../features/agents/present';
import { useProfile } from '../../../../../features/profile/data';
import { planFromShared } from '../../../../../features/social/copy';
import { fetchCopySource, useAddComment, useCheer, useComments, useDeleteComment, useItem, useReport } from '../../../../../features/social/data';
import { FeedCard, FeedSkeleton } from '../../../../../features/social/FeedCard';
import { countOf, nameOf } from '../../../../../features/social/present';
import { ReportSheet } from '../../../../../features/social/ReportSheet';
import { UserRow } from '../../../../../features/social/UserRow';
import { useNow } from '../../../../../lib/useNow';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../../user/UserScope';
import { GhostButton } from '../../../../../ui/Button';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { Field } from '../../../../../ui/Field';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { TextButton } from '../../../../../ui/TextButton';
import { Body, Label } from '../../../../../ui/Text';

/** One post or workout (S2): cheers, comments, copy it as your template (S9), report it (S4). */
export default function Post() {
  const t = useTheme();
  const { key } = useLocalSearchParams<{ key: string }>();
  const q = useItem(key);
  if (!parseItemKey(key ?? '')) return <Missing />;
  if (q.data === undefined)
    return (
      <Screen>
        {q.isError ? <Body tone="danger" style={{ marginTop: t.space.xl }}>This post isn't available. It may have been removed or its owner changed who can see it.</Body> : <FeedSkeleton />}
      </Screen>
    );
  return <PostBodyScreen item={q.data} />;
}

function Missing() {
  return (
    <Screen>
      <PageHeader eyebrow="Network" title="Not found" sub="This link doesn't point to a post." />
    </Screen>
  );
}

function PostBodyScreen({ item }: { item: FeedItem }) {
  const t = useTheme();
  const dialog = useDialog();
  const now = useNow(60_000);
  const { units } = useProfile();
  const { userId, shares, library, templates, db } = useUserScope();
  const cheer = useCheer();
  const comments = useComments(item.key);
  const add = useAddComment(item.key);
  const del = useDeleteComment(item.key);
  const report = useReport();
  const [text, setText] = useState('');
  const [copy, setCopy] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const mine = item.owner.id === userId;

  const send = () => {
    const body = text.trim();
    if (!body) return;
    add.mutate(body, { onSuccess: () => setText('') });
  };

  const copyAsTemplate = async () => {
    setCopy({ busy: true, error: null });
    try {
      const src = await fetchCopySource(item.key);
      const tpl = db.write(() => {
        const { plan } = planFromShared(
          src.workout,
          src.exercises,
          {
            has: (id) => {
              const e = library.get(id);
              return e && !e.deleted ? { setTypes: e.setTypes } : undefined;
            },
            adopt: (doc) => library.adoptCustom(doc),
          },
          Crypto.randomUUID,
        );
        return templates.fromPlan(plan, `${src.workout.name} (from ${nameOf(item.owner)})`);
      });
      setCopy({ busy: false, error: null });
      router.push({ pathname: '/workout/template/[id]', params: { id: tpl.id } });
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
    <Screen>
      <View style={{ marginTop: t.space.lg }}>
        <FeedCard item={item} units={units} now={now} open={false} onCheer={(on) => cheer.mutate({ key: item.key, on })} />
      </View>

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

      <View style={{ marginTop: t.space.lg, gap: t.space.sm }}>
        <Label>{comments.data ? countOf(comments.data.length, 'comment') : 'Comments'}</Label>
        {comments.data === undefined
          ? comments.isError
            ? <Body tone="danger">Couldn't load comments.</Body>
            : null
          : comments.data.map((c) => (
              <View key={c.id}>
                <UserRow user={c.author} detail={`${agoLabel(c.at, now)}`} />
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
    </Screen>
  );
}
