import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { router } from 'expo-router';
import { Pressable, View, useWindowDimensions, type TextInput } from 'react-native';
import { SOCIAL_LIMITS, type Comment } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useTransitionReady } from '../../lib/useTransitionReady';
import { useAgo } from '../../ui/Ago';
import { BoxInput } from '../../ui/BoxInput';
import { Avatar } from '../../ui/Avatar';
import { accentFill } from '../../ui/energy';
import { useDialog } from '../../ui/dialog/DialogHost';
import { IconButton } from '../../ui/IconButton';
import { ProblemText } from '../../ui/ProblemText';
import { whyFailed } from '../../ui/notice/notSaved';
import { Body, Label } from '../../ui/Text';
import { useAddComment, useComments, useDeleteComment } from './data';
import { countOf, nameOf } from './present';

const AVATAR = 32;
/** A comment being written grows to this many lines, then moves inside its box. */
const MOST_LINES = 5;
const LINE_H = 22;

/** What people said about a post, and a place to say something. `mine`: your own post, where you may delete anyone's comment. */
export function Comments({ itemKey, mine, write, onReport }: { itemKey: string; mine: boolean; /** Opened to write one: the box is ready, in view above the keyboard. */ write: boolean; onReport: (c: Comment) => void }) {
  const t = useTheme();
  const dialog = useDialog();
  const q = useComments(itemKey);
  const del = useDeleteComment(itemKey);
  const ask = async (c: Comment) => {
    if (await dialog.confirm({ title: 'Delete this comment?', message: c.body, confirmLabel: 'Delete', tone: 'danger' })) del.mutate(c.id);
  };
  return (
    <View style={{ gap: t.space.md }}>
      <Label>{q.data === undefined ? 'Comments' : q.data.length ? countOf(q.data.length, 'comment') : 'No comments yet'}</Label>
      {q.data === undefined && q.isError ? <Body tone="danger">Couldn't load comments.</Body> : null}
      {q.data?.map((c) => <CommentRow key={c.id} comment={c} onDelete={c.mine || mine ? () => void ask(c) : undefined} onReport={c.mine ? undefined : () => onReport(c)} />)}
      <Compose itemKey={itemKey} write={write} />
    </View>
  );
}

/** One comment: who and when on one line, what they said under it, and what you may do with it at the end. */
function CommentRow({ comment: c, onDelete, onReport }: { comment: Comment; onDelete?: () => void; onReport?: () => void }) {
  const t = useTheme();
  const ago = useAgo(c.at);
  const open = () => router.push({ pathname: '/social/u/[username]', params: { username: c.author.username } });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm }}>
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${nameOf(c.author)}, open profile`} hitSlop={8}>
        <Avatar uri={c.author.avatarUrl} size={AVATAR} />
      </Pressable>
      <View accessible style={{ flex: 1, gap: t.space.xxs }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
          <Label tone="ink" numberOfLines={1} style={{ fontWeight: '700', flexShrink: 1 }}>
            {nameOf(c.author)}
          </Label>
          <Label numberOfLines={1}>{ago}</Label>
        </View>
        <Body>{c.body}</Body>
      </View>
      {onReport ? <IconButton glyph="flag" size={18} accessibilityLabel="Report comment" onPress={onReport} /> : null}
      {onDelete ? <IconButton glyph="trash" size={18} accessibilityLabel="Delete comment" onPress={onDelete} /> : null}
    </View>
  );
}

/** One box: write, and send with the arrow in it. A comment that couldn't be sent stays where it was written. */
function Compose({ itemKey, write }: { itemKey: string; write: boolean }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const add = useAddComment(itemKey);
  const [text, setText] = useState('');
  const body = text.trim();
  const ready = !!body && !add.isPending;
  const send = () => add.mutate(body, { onSuccess: () => setText((now) => (now.trim() === body ? '' : now)) });
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const arrived = useTransitionReady();
  useEffect(() => {
    if (write && arrived) box.current?.focus();
  }, [write, arrived]);
  return (
    <View style={{ gap: t.space.xs }}>
      <BoxInput
        ref={box}
        value={text}
        onChangeText={setText}
        placeholder="Add a comment"
        accessibilityLabel="Add a comment"
        maxLength={SOCIAL_LIMITS.commentMax}
        multiline
        look="filled"
        error={add.isError}
        box={{ alignItems: 'flex-end', paddingRight: t.space.xs }}
        style={{ fontWeight: '500', alignSelf: 'center', maxHeight: MOST_LINES * LINE_H * fontScale + 2 * t.space.sm }}
        end={
          <Pressable
            onPress={send}
            disabled={!ready}
            accessibilityRole="button"
            accessibilityLabel={add.isPending ? 'Sending comment' : 'Send comment'}
            accessibilityState={{ disabled: !ready, busy: add.isPending }}
            hitSlop={6}
            style={({ pressed }) => ({ width: t.space.xl, height: t.space.xl, marginBottom: t.space.xs, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', ...(ready ? accentFill(t, pressed) : { backgroundColor: t.colors.line }) })}
          >
            <Glyph name="arrow.forward" size={18} color={ready ? t.colors.onAccent : t.colors.inkMuted} />
          </Pressable>
        }
      />
      <ProblemText text={add.isError ? whyFailed(add.error) : null} />
    </View>
  );
}
