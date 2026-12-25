import { memo, useMemo } from 'react';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { bestMedal, perfMetric, recordAchievements, type FeedItem, type ResolvedUnits, type SharedWorkout, type ShareKind } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useAgo } from '../../ui/Ago';
import { Avatar } from '../../ui/Avatar';
import { IconAction } from '../../ui/IconAction';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { Skeleton } from '../../ui/Skeleton';
import { StatStrip, type Stat } from '../../ui/StatStrip';
import { cardLook } from '../../ui/energy';
import { Body, Display, Kicker, Label } from '../../ui/Text';
import { useExerciseLookup } from '../exercises/catalog';
import type { LibraryExercise } from '../exercises/library';
import { ExercisePhoto } from '../exercises/ExercisePhoto';
import { exerciseNames } from '../templates/format';
import { durationOf, headlineOf, supportingStats, workoutStats } from '../workout/format';
import { STAT_GLYPH, ScoreFace } from '../workout/RecapParts';
import { ExerciseRail, ScorePanel } from '../workout/WorkoutSummary';
import { medalWords, perfValueText } from '../performance/present';
import { nameOf, postDid, postLine, postTitle, setLine, setTypePrefix, sharedPlan } from './present';

/**
 * What a cover reads from the user's exercise library: one lookup, giving each exercise's facts for
 * the scoreboard and its catalogue photo. Passed in, because the share preview is drawn in a sheet,
 * outside the signed-in scope the library hook needs.
 */
export type PostCatalog = (exerciseId: string) => LibraryExercise | undefined;

/** The library a cover reads, live: call inside the signed-in scope and pass it down. */
export const usePostCatalog: () => PostCatalog = useExerciseLookup;

/** Exercise photos a cover shows, the last one counting the rest ("+4"). */
const COVER_PHOTOS = 3;

/**
 * Every set of a shared workout, exercise by exercise, then its note, its records and what the owner
 * hid. Values read in the viewer's own units (S16). A post's own page shows it under the cover; a
 * shared set or exercise is small enough to show it on the cover too.
 */
export function PostSets({ workout: w, units, named = true }: { workout: SharedWorkout; units: ResolvedUnits; /** False where the one exercise's name already stands above. */ named?: boolean }) {
  const t = useTheme();
  const prs = recordAchievements(w.records);
  const hidden = [w.weightsHidden ? 'Weights hidden' : null, w.bodyFiguresHidden ? 'Some figures hidden' : null].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: t.space.md }}>
      {w.exercises.map((e) => (
        <View key={e.id} style={{ gap: t.space.xs }}>
          {named ? <Body weight="700">{e.name}</Body> : null}
          {e.sets.length === 0 ? (
            <Label>No sets</Label>
          ) : (
            e.sets.map((s, i) => (
              <View key={s.id} style={{ flexDirection: 'row', gap: t.space.sm }}>
                <Label style={{ width: t.type.kickerGlyph * 2, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{String(i + 1)}</Label>
                <Label tone="ink" style={{ flex: 1 }}>
                  {setTypePrefix(s.type)}
                  {setLine(s.values, e.metrics, units) || 'done'}
                </Label>
              </View>
            ))
          )}
        </View>
      ))}
      {w.note ? <Body tone="muted">{w.note}</Body> : null}
      {prs.length ? (
        <View style={{ gap: t.space.xs }}>
          {prs.map((a) => {
            // The PRs the owner made visible. A figure that carries body weight the viewer may not
            // see keeps its medal without its number.
            const ex = w.exercises.find((e) => e.id === a.exerciseInstanceId);
            const top = a.records[0]!;
            const def = perfMetric(top.kind);
            return (
              <View key={a.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Medal rank={a.rank} size={16} />
                <Label tone="ink" style={{ flex: 1 }}>
                  {medalWords(a.rank)} · {ex?.name ?? 'Exercise'} · {def?.label ?? top.kind}
                  {top.value != null ? `: ${perfValueText(top.kind, top.value, units)}` : ''}
                </Label>
              </View>
            );
          })}
        </View>
      ) : null}
      {hidden ? <Label>{hidden}</Label> : null}
    </View>
  );
}

/**
 * The figures of a shared workout: its headline total, time (a whole workout), one more figure and records. Worked
 * out on this phone from what was shared, with no body data, so a hidden weight or figure counts as nothing, never as
 * a guess. `score` is how they stand: a `board`, as on the recap (ADR 0040, 0045), its total lit over the rail of the
 * exercises and the slash; or a `row`, all alike and small, under a name that is the point (ADR 0076).
 */
export function PostScore({ workout: w, units, whole, facts, score }: { workout: SharedWorkout; units: ResolvedUnits; whole: boolean; facts: PostCatalog; score: 'board' | 'row' }) {
  const t = useTheme();
  const plan = useMemo(() => sharedPlan(w), [w]);
  const stats = workoutStats(plan, { facts, counted: new Set(w.counted), bodyMassKg: null }, units);
  const head = headlineOf(stats);
  const prs = recordAchievements(w.records).length;
  const medal = bestMedal(w.records);
  const side: Stat[] = [
    ...(whole && w.endedAt ? [{ label: 'Time', value: durationOf(w), icon: 'timer' } satisfies Stat] : []),
    ...supportingStats(stats, 1).map(({ id, ...s }) => ({ ...s, icon: STAT_GLYPH[id] })),
    {
      label: 'PRs',
      value: String(prs),
      icon: 'trophy',
      tone: prs > 0 ? 'accent' : 'ink',
      lead: medal ? { mark: <Medal rank={medal} />, label: `best ${MEDAL_NAMES[medal].toLowerCase()} medal` } : undefined,
    },
  ];
  if (score === 'row') return <StatStrip size={t.type.section} stats={[{ label: stats[head.id].label, value: head.text, icon: STAT_GLYPH[head.id] }, ...side]} />;
  return (
    <ScorePanel rounded>
      <ScoreFace head={head} side={side} change={null} />
      <ExerciseRail exercises={plan.exercises} finished />
    </ScorePanel>
  );
}

/**
 * The exercises' catalogue photos in a row: the first few, the last one counting the rest. An
 * exercise with no photo (one of the owner's own) is left out; a post with none shows no row.
 */
export function PostPhotos({ workout: w, lookup }: { workout: SharedWorkout; lookup: PostCatalog }) {
  const t = useTheme();
  const photos = w.exercises.flatMap((e) => {
    const imagePath = lookup(e.exerciseId)?.imagePath;
    return imagePath ? [{ id: e.id, imagePath }] : [];
  });
  if (photos.length === 0) return null;
  const shown = photos.slice(0, COVER_PHOTOS);
  const more = photos.length - shown.length;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', gap: t.space.xs }}>
      {shown.map((p, i) => (
        <ExercisePhoto key={p.id} imagePath={p.imagePath} style={{ flex: 1, aspectRatio: 1 }}>
          {i === shown.length - 1 && more > 0 ? (
            <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.scrim }]}>
              <Kicker tone="ink">{`+${more}`}</Kicker>
            </View>
          ) : null}
        </ExercisePhoto>
      ))}
    </View>
  );
}

/** Which parts a cover has; each place that shows one says (ADR 0076). */
export interface CoverParts {
  /** The name of the workout or exercise as the headline, the largest words in the post. */
  title: boolean;
  score: 'board' | 'row';
  photos: boolean;
}
/** In a list of posts, and in the preview of one: the name first, its figures small under it. */
export const COVER_IN_FEED: CoverParts = { title: true, score: 'row', photos: false };
/** On the post's own page, where the header above names the workout. */
export const COVER_OPENED: CoverParts = { title: false, score: 'board', photos: true };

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
      {parts.photos ? <PostPhotos workout={w} lookup={catalog} /> : null}
      {whole ? (
        <Body tone="muted" numberOfLines={2}>
          {exerciseNames(w.exercises, 3) || 'No exercises'}
        </Body>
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
  const catalog = usePostCatalog();
  const when = `${ago}${item.edited ? ' · edited' : ''}`;
  const did = postDid(item.share, item.workout);
  return (
    <View style={{ padding: t.space.md, gap: t.space.md, ...cardLook(t) }}>
      <Pressable
        onPress={() => router.push({ pathname: '/social/u/[username]', params: { username: item.owner.username } })}
        accessibilityRole="button"
        accessibilityLabel={`${nameOf(item.owner)}, open profile`}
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
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <Label numberOfLines={1} style={{ flexShrink: 1 }}>
              <Label tone="ink" style={{ fontWeight: '700' }}>
                {nameOf(item.owner)}
              </Label>
              {did ? ` ${did}` : ''}
            </Label>
            <Label>{` · ${when}`}</Label>
          </View>
        )}
      </Pressable>
      <Pressable onPress={opened ? undefined : go} disabled={opened} accessibilityRole={opened ? undefined : 'button'} accessibilityHint={opened ? undefined : 'Opens the post'} style={({ pressed }) => ({ gap: t.space.sm, opacity: pressed ? 0.7 : 1 })}>
        <PostCover workout={item.workout} share={item.share} units={units} catalog={catalog} caption={item.share?.caption} parts={opened ? COVER_OPENED : COVER_IN_FEED} />
        {item.companions.length ? <Label>With {item.companions.map(nameOf).join(', ')}</Label> : null}
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <IconAction
          glyph={item.cheered ? 'cheer.filled' : 'cheer'}
          label={item.cheered ? 'Take back your cheer' : 'Cheer'}
          badge={item.cheers ? String(item.cheers) : undefined}
          active={item.cheered}
          onPress={() => onCheer(!item.cheered)}
        />
        <IconAction glyph="comment" label="Comments" badge={item.comments ? String(item.comments) : undefined} onPress={go} />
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
