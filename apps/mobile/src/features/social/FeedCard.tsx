import { memo } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { perfMetric, recordAchievements, type FeedItem, type ResolvedUnits, type SharedWorkout } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Avatar } from '../../ui/Avatar';
import { IconAction } from '../../ui/IconAction';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Label } from '../../ui/Text';
import { agoLabel } from '../agents/present';
import { lengthOf } from '../workout/format';
import { medalWords, perfValueText } from '../performance/present';
import { countOf, nameOf, postLine, setLine, setTypePrefix } from './present';

/**
 * What a post shows of its workout: a set or an exercise set by set, a whole workout an exercise
 * a line. Values read in the viewer's own units (S16); what the owner hid says so.
 */
export function PostBody({ workout: w, units, whole }: { workout: SharedWorkout; units: ResolvedUnits; whole: boolean }) {
  const t = useTheme();
  const prs = recordAchievements(w.records);
  return (
    <View style={{ gap: t.space.sm }}>
      {w.exercises.map((e) => (
        <View key={e.id} style={{ gap: 2 }}>
          <Body weight="700">{e.name}</Body>
          {whole ? (
            <Label>{e.sets.length ? `${countOf(e.sets.length, 'set')} · ${setLine(e.sets[0]!.values, e.metrics, units) || 'done'}` : 'No sets'}</Label>
          ) : (
            e.sets.map((s, i) => (
              <Label key={s.id}>
                {i + 1}. {setTypePrefix(s.type)}
                {setLine(s.values, e.metrics, units) || 'done'}
              </Label>
            ))
          )}
        </View>
      ))}
      {w.note ? <Body tone="muted">{w.note}</Body> : null}
      {prs.map((a) => {
        // The PRs the owner made visible (the feed lists them with their workout). A figure that
        // carries body weight the viewer may not see keeps its medal without its number.
        const ex = w.exercises.find((e) => e.id === a.exerciseInstanceId);
        const top = a.records[0]!;
        const def = perfMetric(top.kind);
        return (
          <Label key={a.key}>
            {medalWords(a.rank)} · {ex?.name ?? 'Exercise'} · {def?.label ?? top.kind}
            {top.value != null ? `: ${perfValueText(top.kind, top.value, units)}` : ''}
          </Label>
        );
      })}
      <Label>
        {[whole && w.endedAt ? lengthOf(w) : null, prs.length ? countOf(prs.length, 'PR') : null, w.weightsHidden ? 'Weights hidden' : null, w.bodyFiguresHidden ? 'Some figures hidden' : null]
          .filter(Boolean)
          .join(' · ')}
      </Label>
    </View>
  );
}

/** One post in the feed or on a profile. Cheer on the card; the rest on the post's own page. */
export const FeedCard = memo(function FeedCard({ item, units, now, onCheer, open = true }: { item: FeedItem; units: ResolvedUnits; now: number; onCheer: (on: boolean) => void; open?: boolean }) {
  const t = useTheme();
  const go = () => router.push({ pathname: '/social/post/[key]', params: { key: item.key } });
  const whole = !item.share || item.share.kind === 'workout';
  return (
    <View style={{ paddingVertical: t.space.md, gap: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <Pressable
        onPress={() => router.push({ pathname: '/social/u/[username]', params: { username: item.owner.username } })}
        accessibilityRole="button"
        accessibilityLabel={`${nameOf(item.owner)}, open profile`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, opacity: pressed ? 0.7 : 1 })}
      >
        <Avatar uri={item.owner.avatarUrl} size={36} />
        <View style={{ flex: 1 }}>
          <Body weight="700" numberOfLines={1}>
            {nameOf(item.owner)}
          </Body>
          <Label numberOfLines={1}>
            {postLine(item.share, item.workout)} · {agoLabel(item.at, now)}
            {item.edited ? ' · edited' : ''}
          </Label>
        </View>
      </Pressable>
      <Pressable onPress={open ? go : undefined} disabled={!open} accessibilityRole={open ? 'button' : undefined} accessibilityLabel={open ? 'Open post' : undefined} style={({ pressed }) => ({ gap: t.space.sm, opacity: pressed ? 0.7 : 1 })}>
        {item.share?.caption ? <Body>{item.share.caption}</Body> : null}
        <PostBody workout={item.workout} units={units} whole={whole} />
        {item.companions.length ? <Label>With {item.companions.map(nameOf).join(', ')}</Label> : null}
      </Pressable>
      <View style={{ flexDirection: 'row', gap: t.space.md }}>
        <IconAction
          glyph={item.cheered ? 'cheer.filled' : 'cheer'}
          label={item.cheered ? 'Take back your cheer' : 'Cheer'}
          badge={item.cheers ? String(item.cheers) : undefined}
          active={item.cheered}
          onPress={() => onCheer(!item.cheered)}
        />
        <IconAction glyph="comment" label="Comments" badge={item.comments ? String(item.comments) : undefined} onPress={go} />
      </View>
    </View>
  );
});

/** Stand-in posts while the feed loads (ADR 0003). */
export function FeedSkeleton() {
  const t = useTheme();
  return (
    <View accessibilityLabel="Loading posts" style={{ gap: t.space.lg, marginTop: t.space.md }}>
      {[0, 1].map((i) => (
        <View key={i} style={{ gap: t.space.sm }}>
          <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
            <Skeleton width={36} height={36} style={{ borderRadius: 18 }} />
            <Skeleton width="45%" height={16} />
          </View>
          <Skeleton width="70%" height={16} />
          <Skeleton width="55%" height={14} />
          <Skeleton width="40%" height={14} />
        </View>
      ))}
    </View>
  );
}
