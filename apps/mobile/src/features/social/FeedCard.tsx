import { memo, useMemo } from 'react';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
import { bestMedal, perfMetric, recordAchievements, type FeedItem, type ResolvedUnits, type SharedWorkout, type StatContext } from '@swole/shared';
import { env } from '../../lib/env';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Avatar } from '../../ui/Avatar';
import { IconAction } from '../../ui/IconAction';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { Skeleton } from '../../ui/Skeleton';
import { StatCell, type Stat } from '../../ui/StatStrip';
import { Body, Kicker, Label } from '../../ui/Text';
import { agoLabel } from '../agents/present';
import { useExerciseFacts, useExerciseLookup } from '../exercises/catalog';
import type { LibraryExercise } from '../exercises/library';
import { exerciseImageUrl } from '../exercises/images';
import { exerciseNames } from '../templates/format';
import { durationOf, headlineOf, supportingStats, workoutStats } from '../workout/format';
import { Headline, STAT_GLYPH } from '../workout/RecapParts';
import { ExerciseRail, ScorePanel } from '../workout/WorkoutSummary';
import { medalWords, perfValueText } from '../performance/present';
import { nameOf, postLine, setLine, setTypePrefix, sharedPlan } from './present';

/**
 * What a cover reads from the user's exercise library: each exercise's facts for the scoreboard and
 * its catalogue entry for the photo. Passed in, because the share preview is drawn in a sheet,
 * outside the signed-in scope those hooks need.
 */
export interface PostCatalog {
  facts: StatContext['facts'];
  lookup: (exerciseId: string) => LibraryExercise | undefined;
}

/** The library a cover reads, live: call inside the signed-in scope and pass it down. */
export function usePostCatalog(): PostCatalog {
  const facts = useExerciseFacts();
  const lookup = useExerciseLookup();
  return useMemo(() => ({ facts, lookup }), [facts, lookup]);
}

/** Exercise photos a cover shows, the last one counting the rest ("+4"). */
const COVER_PHOTOS = 3;

/**
 * Every set of a shared workout, exercise by exercise, then its note, its records and what the owner
 * hid. Values read in the viewer's own units (S16). A post's own page shows it under the cover; a
 * shared set or exercise is small enough to show it on the cover too.
 */
export function PostSets({ workout: w, units }: { workout: SharedWorkout; units: ResolvedUnits }) {
  const t = useTheme();
  const prs = recordAchievements(w.records);
  const hidden = [w.weightsHidden ? 'Weights hidden' : null, w.bodyFiguresHidden ? 'Some figures hidden' : null].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: t.space.md }}>
      {w.exercises.map((e) => (
        <View key={e.id} style={{ gap: t.space.xs }}>
          <Body weight="700">{e.name}</Body>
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
 * The scoreboard of a shared workout, as on the recap (ADR 0040, 0045): its headline number lit,
 * time (a whole workout), one more figure and records beside it, and the rail of its exercises.
 * Totals are worked out on this phone from what was shared, with no body data, so a hidden weight
 * or figure counts as nothing, never as a guess.
 */
export function PostScore({ workout: w, units, whole, facts }: { workout: SharedWorkout; units: ResolvedUnits; whole: boolean; facts: PostCatalog['facts'] }) {
  const t = useTheme();
  const plan = useMemo(() => sharedPlan(w), [w]);
  const stats = workoutStats(plan, { facts, bodyMassKg: null }, units);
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
  return (
    <ScorePanel rounded>
      <View style={{ flexDirection: 'row', paddingTop: t.space.sm }}>
        <View style={{ flex: 1, paddingHorizontal: t.space.md, justifyContent: 'center' }}>
          <Headline glyph={STAT_GLYPH[head.id]} label={head.label} value={head.text} change={null} />
        </View>
        <View style={{ flex: 1, borderLeftWidth: 1, borderColor: t.colors.line }}>
          {side.map((s, n) => (
            <StatCell
              key={s.label}
              stat={s}
              style={{ paddingHorizontal: t.space.md, paddingTop: n === 0 ? 0 : t.space.xs, paddingBottom: t.space.xs, borderTopWidth: n === 0 ? 0 : 1, borderColor: t.colors.line }}
            />
          ))}
        </View>
      </View>
      <ExerciseRail exercises={plan.exercises} finished />
    </ScorePanel>
  );
}

/**
 * The exercises' catalogue photos in a row: the first few, the last one counting the rest. An
 * exercise with no photo (one of the owner's own) is left out; a post with none shows no row.
 */
export function PostPhotos({ workout: w, lookup }: { workout: SharedWorkout; lookup: PostCatalog['lookup'] }) {
  const t = useTheme();
  const photos = w.exercises.flatMap((e) => {
    const url = exerciseImageUrl(lookup(e.exerciseId)?.imagePath ?? null, env.supabaseUrl);
    return url ? [{ id: e.id, url }] : [];
  });
  if (photos.length === 0) return null;
  const shown = photos.slice(0, COVER_PHOTOS);
  const more = photos.length - shown.length;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', gap: t.space.xs }}>
      {shown.map((p, i) => (
        <View key={p.id} style={{ flex: 1, aspectRatio: 1, borderRadius: t.radius.sm, overflow: 'hidden', backgroundColor: t.colors.raised }}>
          <Image source={p.url} cachePolicy="memory-disk" contentFit="cover" transition={t.motion.base} style={StyleSheet.absoluteFill} />
          {i === shown.length - 1 && more > 0 ? (
            <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.scrim }]}>
              <Kicker tone="ink">{`+${more}`}</Kicker>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/**
 * What a post is about, as a cover (ADR 0045): the scoreboard, the exercises' photos and names. A
 * shared set or exercise adds its sets, being small. The feed, a profile and the share preview
 * show this; the post's own page adds every set under it.
 */
export function PostCover({ workout: w, units, whole, catalog }: { workout: SharedWorkout; units: ResolvedUnits; whole: boolean; catalog: PostCatalog }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <PostScore workout={w} units={units} whole={whole} facts={catalog.facts} />
      <PostPhotos workout={w} lookup={catalog.lookup} />
      {whole ? (
        <Body tone="muted" numberOfLines={2}>
          {exerciseNames(w.exercises, 3) || 'No exercises'}
        </Body>
      ) : (
        <PostSets workout={w} units={units} />
      )}
    </View>
  );
}

/**
 * One post in the feed or on a profile (ADR 0045): a card with who and when, the caption and the
 * cover, then cheer and comments. The card opens the post's own page, which has every set.
 */
export const FeedCard = memo(function FeedCard({ item, units, now, onCheer, open = true }: { item: FeedItem; units: ResolvedUnits; now: number; onCheer: (on: boolean) => void; open?: boolean }) {
  const t = useTheme();
  const go = () => router.push({ pathname: '/social/post/[key]', params: { key: item.key } });
  const whole = !item.share || item.share.kind === 'workout';
  const catalog = usePostCatalog();
  return (
    <View style={{ padding: t.space.md, gap: t.space.md, borderRadius: t.radius.md, borderWidth: t.effects.stroke, borderColor: t.colors.line, backgroundColor: t.colors.surface }}>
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
      <Pressable onPress={open ? go : undefined} disabled={!open} accessibilityRole={open ? 'button' : undefined} accessibilityLabel={open ? 'Open post' : undefined} style={({ pressed }) => ({ gap: t.space.md, opacity: pressed ? 0.7 : 1 })}>
        {item.share?.caption ? <Body>{item.share.caption}</Body> : null}
        <PostCover workout={item.workout} units={units} whole={whole} catalog={catalog} />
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
        {open ? (
          <Pressable onPress={go} accessibilityRole="button" hitSlop={8} style={({ pressed }) => ({ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: t.space.xs, opacity: pressed ? 0.6 : 1 })}>
            <Label tone="accent">View post</Label>
            <Glyph name="arrow.forward" size={t.type.kickerGlyph} color={t.colors.accent} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

/** Stand-in posts while the feed loads (ADR 0003): the cover's shape. */
export function FeedSkeleton() {
  const t = useTheme();
  const third = (
    <View style={{ flex: 1 }}>
      <Skeleton width="100%" height={72} />
    </View>
  );
  return (
    <View accessibilityLabel="Loading posts" style={{ gap: t.space.md, marginTop: t.space.md }}>
      {[0, 1].map((i) => (
        <View key={i} style={{ gap: t.space.md, padding: t.space.md, borderRadius: t.radius.md, borderWidth: t.effects.stroke, borderColor: t.colors.line }}>
          <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
            <Skeleton width={36} height={36} style={{ borderRadius: 18 }} />
            <Skeleton width="45%" height={16} />
          </View>
          <Skeleton width="100%" height={120} />
          <View style={{ flexDirection: 'row', gap: t.space.xs }}>
            {third}
            {third}
            {third}
          </View>
          <Skeleton width="60%" height={14} />
        </View>
      ))}
    </View>
  );
}
