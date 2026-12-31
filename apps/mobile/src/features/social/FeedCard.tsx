import { sideStats } from '../workout/RecapParts';
import { memo, useMemo } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { FeedItem, ResolvedUnits, SharedWorkout, ShareKind } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useAgo } from '../../ui/Ago';
import { Avatar } from '../../ui/Avatar';
import { IconAction } from '../../ui/IconAction';
import { Medal } from '../../ui/Medal';
import { Skeleton } from '../../ui/Skeleton';
import { StatStrip } from '../../ui/StatStrip';
import { cardLook } from '../../ui/energy';
import { Body, Display, Label } from '../../ui/Text';
import { useExerciseLookup } from '../exercises/catalog';
import type { LibraryExercise } from '../exercises/library';
import { durationOf, headlineOf, workoutStats } from '../workout/format';
import { STAT_GLYPH, ScoreFace } from '../workout/RecapParts';
import { ExerciseRail, ScorePanel } from '../workout/WorkoutSummary';
import { PrsMark } from '../performance/ExercisePrs';
import { exercisePrs, perfValueText, setMedals } from '../performance/present';
import { useUserScope } from '../../user/UserScope';
import { usePostMedia } from '../media/hooks';
import { PostMedia } from '../media/MediaStrip';
import { useCheerersSheet } from './Cheerers';
import { FirstExercises } from './FirstExercises';
import { nameOf, postDid, postLine, postTitle, setLine, setTypePrefix, sharedPlan } from './present';

/**
 * What a cover reads from the user's exercise library: one lookup, giving each exercise's facts for
 * the scoreboard. Passed in, because the share preview is drawn in a sheet, outside the signed-in scope the library hook needs.
 */
export type PostCatalog = (exerciseId: string) => LibraryExercise | undefined;

/** The library a cover reads, live: call inside the signed-in scope and pass it down. */
export const usePostCatalog: () => PostCatalog = useExerciseLookup;

/**
 * Every set of a shared workout, exercise by exercise, with the medals they earned, then its note and what the owner
 * hid. Values read in the viewer's own units (S16). A post's own page shows it under the cover; a
 * shared set or exercise is small enough to show it on the cover too.
 */
export function PostSets({ workout: w, units, named = true }: { workout: SharedWorkout; units: ResolvedUnits; /** False where the one exercise's name already stands above. */ named?: boolean }) {
  const t = useTheme();
  const medals = setMedals(w.records);
  const hidden = [w.weightsHidden ? 'Weights hidden' : null, w.bodyFiguresHidden ? 'Some figures hidden' : null].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: t.space.md }}>
      {w.exercises.map((e) => {
        // The PRs the owner made visible, on the exercise and on the set that earned each.
        const prs = exercisePrs(w.records, new Set([e.id]));
        const whole = prs.records.find((r) => r.setId === null);
        return (
          <View key={e.id} style={{ gap: t.space.xs }}>
            {named ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Body weight="700" style={{ flexShrink: 1 }}>
                  {e.name}
                </Body>
                {prs.best ? <PrsMark exercise={e} best={prs.best} count={prs.count} records={() => prs.records} units={units} /> : null}
              </View>
            ) : null}
            {e.sets.length === 0 ? (
              <Label>No sets</Label>
            ) : (
              e.sets.map((s, i) => {
                const medal = medals.get(s.id);
                return (
                  <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                    <Label style={{ width: t.type.kickerGlyph * 2, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{String(i + 1)}</Label>
                    <Label tone="ink" style={{ flexShrink: 1 }}>
                      {setTypePrefix(s.type)}
                      {setLine(s.values, e.metrics, units) || 'done'}
                    </Label>
                    {medal ? <Medal rank={medal} size={16} /> : null}
                  </View>
                );
              })
            )}
            {whole ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <View style={{ width: t.type.kickerGlyph * 2, alignItems: 'flex-end' }}>
                  <Medal rank={whole.rank as 1 | 2 | 3} size={16} />
                </View>
                <Label tone="ink" style={{ flexShrink: 1 }}>{['All sets together', whole.value === null ? null : perfValueText(whole.kind, whole.value, units)].filter(Boolean).join(' ')}</Label>
              </View>
            ) : null}
          </View>
        );
      })}
      {w.note ? <Body tone="muted">{w.note}</Body> : null}
      {hidden ? <Label>{hidden}</Label> : null}
    </View>
  );
}

/**
 * The figures of a shared workout: its headline total, time (a whole workout), one more figure and records. Worked
 * out on this phone from what was shared, with no body data, so a hidden weight or figure counts as nothing, never as
 * a guess. `score` is how they stand: a `board`, as on the recap (ADR 0040, 0045), its total lit over the rail of the
 * exercises; or a `row`, all alike and small, under a name that is the point (ADR 0076).
 */
export function PostScore({ workout: w, units, whole, facts, score }: { workout: SharedWorkout; units: ResolvedUnits; whole: boolean; facts: PostCatalog; score: 'board' | 'row' }) {
  const t = useTheme();
  const plan = useMemo(() => sharedPlan(w), [w]);
  const stats = workoutStats(plan, { facts, counted: new Set(w.counted), bodyMassKg: null }, units);
  const head = headlineOf(stats);
  const side = sideStats(stats, whole && w.endedAt ? durationOf(w) : null, w.records);
  if (score === 'row') return <StatStrip size={t.type.section} stats={[{ label: stats[head.id].label, value: head.text, icon: STAT_GLYPH[head.id] }, ...side]} />;
  return (
    <ScorePanel inside>
      <ScoreFace head={head} side={side} change={null} />
      <ExerciseRail exercises={plan.exercises} finished />
    </ScorePanel>
  );
}

/** Which parts a cover has; each place that shows one says (ADR 0076). */
export interface CoverParts {
  /** The name of the workout or exercise as the headline, the largest words in the post. */
  title: boolean;
  score: 'board' | 'row';
}
/** In a list of posts, and in the preview of one: the name first, its figures small under it. */
export const COVER_IN_FEED: CoverParts = { title: true, score: 'row' };
/** On the post's own page, where the header above names the workout. */
export const COVER_OPENED: CoverParts = { title: false, score: 'board' };

/** What a post is about, as a cover (ADR 0045, 0076): the parts it is given, and the exercises' names. A shared set or exercise adds its sets, being small. */
export function PostCover({ workout: w, share, units, catalog, caption, parts }: { workout: SharedWorkout; share: { kind: ShareKind } | null; units: ResolvedUnits; catalog: PostCatalog; caption?: string; parts: CoverParts }) {
  const t = useTheme();
  const whole = !share || share.kind === 'workout';
  return (
    <View style={{ gap: parts.title ? t.space.sm : t.space.md }}>
      {parts.title ? (
        <Display size={t.type.cardValue} numberOfLines={2}>
          {postTitle(share, w)}
        </Display>
      ) : null}
      {caption ? <Body>{caption}</Body> : null}
      <PostScore workout={w} units={units} whole={whole} facts={catalog} score={parts.score} />
      {whole ? (
        <FirstExercises names={w.exercises.map((e) => e.name)} />
      ) : (
        <PostSets workout={w} units={units} named={!parts.title || w.exercises.length > 1} />
      )}
    </View>
  );
}

/**
 * One post in the feed or on a profile (ADR 0045, 0076): a card with who and when on one small line, then what it is
 * about, as large as it gets, then cheer and comments. The card opens the post's own page (`opened`), which has every set.
 */
export const FeedCard = memo(function FeedCard({ item, units, onCheer, opened = false }: { item: FeedItem; units: ResolvedUnits; onCheer: (on: boolean) => void; opened?: boolean }) {
  // Only the label's own text re-renders the card, when it changes ("8 min ago" → "9 min ago").
  const ago = useAgo(item.at);
  const t = useTheme();
  const go = () => router.push({ pathname: '/social/post/[key]', params: { key: item.key } });
  const write = () => router.push({ pathname: '/social/post/[key]', params: { key: item.key, write: '1' } });
  const catalog = usePostCatalog();
  const when = `${ago}${item.edited ? ' · edited' : ''}`;
  const did = postDid(item.share, item.workout);
  const { engine, userId } = useUserScope();
  const whoCheered = useCheerersSheet(item.key, item.cheers, item.owner.id === userId);
  const media = usePostMedia(engine, item.owner.id, item.media);
  return (
    <View style={{ padding: t.space.md, gap: t.space.md, ...cardLook(t) }}>
      <Pressable
        onPress={() => router.push({ pathname: '/social/u/[username]', params: { username: item.owner.username } })}
        accessibilityRole="button"
        accessibilityLabel={`${nameOf(item.owner)}${did ? ` ${did}` : ''}, ${when}, open profile`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, opacity: pressed ? 0.7 : 1 })}
      >
        <Avatar uri={item.owner.avatarUrl} size={opened ? 36 : 28} />
        {opened ? (
          <View style={{ flex: 1 }}>
            <Body weight="700" numberOfLines={1}>
              {nameOf(item.owner)}
            </Body>
            <Label numberOfLines={1}>
              {postLine(item.share, item.workout)} · {when}
            </Label>
          </View>
        ) : (
          <Label style={{ flex: 1 }}>
            <Label tone="ink" style={{ fontWeight: '700' }}>
              {nameOf(item.owner)}
            </Label>
            {`${did ? ` ${did}` : ''} · ${when}`}
          </Label>
        )}
      </Pressable>
      <Pressable onPress={opened ? undefined : go} disabled={opened} accessibilityRole={opened ? undefined : 'button'} accessibilityHint={opened ? undefined : 'Opens the post'} style={({ pressed }) => ({ gap: t.space.sm, opacity: pressed ? 0.7 : 1 })}>
        <PostCover workout={item.workout} share={item.share} units={units} catalog={catalog} caption={item.share?.caption} parts={opened ? COVER_OPENED : COVER_IN_FEED} />
        {/* Their own taps: each opens full screen. */}
        <PostMedia items={media} />
        {item.companions.length ? <Label>With {item.companions.map(nameOf).join(', ')}</Label> : null}
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <IconAction
          glyph={item.cheered ? 'cheer.filled' : 'cheer'}
          label={item.cheered ? 'Take back your cheer' : 'Cheer'}
          badge={item.cheers ? String(item.cheers) : undefined}
          active={item.cheered}
          onPress={() => onCheer(!item.cheered)}
          tip={item.cheers ? undefined : 'No cheers yet'}
          hold={item.cheers ? { label: 'See who cheered', open: whoCheered } : undefined}
        />
        {/* On its own page the comments are right below. */}
        {opened ? null : <IconAction glyph="comment" label="Comment" badge={item.comments ? String(item.comments) : undefined} onPress={write} />}
        {opened ? null : (
          <Pressable onPress={go} accessibilityRole="button" hitSlop={8} style={({ pressed }) => ({ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: t.space.xs, opacity: pressed ? 0.6 : 1 })}>
            <Label tone="accent">View post</Label>
            <Glyph name="arrow.forward" size={t.type.kickerGlyph} color={t.colors.accent} />
          </Pressable>
        )}
      </View>
    </View>
  );
});

/** Stand-in posts while the feed loads (ADR 0003): a post's shape. */
export function FeedSkeleton() {
  const t = useTheme();
  return (
    <View accessibilityLabel="Loading posts" style={{ gap: t.space.md }}>
      {[0, 1].map((i) => (
        <View key={i} style={{ gap: t.space.md, padding: t.space.md, ...cardLook(t) }}>
          <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
            <Skeleton width={28} height={28} style={{ borderRadius: 14 }} />
            <Skeleton width="45%" height={14} />
          </View>
          <Skeleton width="60%" height={t.type.cardValue} />
          <Skeleton width="100%" height={48} />
          <Skeleton width="80%" height={16} />
        </View>
      ))}
    </View>
  );
}
