import { StatCell, type Stat } from '../../ui/StatStrip';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { bestMedal, formatSI, recordAchievements, type GlyphSlot, type ResolvedUnits } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { accentFill, textGlow, cardLook } from '../../ui/energy';
import { MEDAL_NAMES, Medal } from '../../ui/Medal';
import { FormGroup, RowLine } from '../../ui/FormGroup';
import { Body, Figure, Kicker, Label } from '../../ui/Text';
import type { ExerciseLine } from './recap';
import { supportingStats, type WorkoutStatsView } from './format';

/** A block of the recap that drops in after the one before it on a fresh finish (`index` sets the order). */
export function RecapBlock({ index, fresh, framed = true, children }: PropsWithChildren<{ index: number; fresh: boolean; framed?: boolean }>) {
  const t = useTheme();
  return (
    <Animated.View
      entering={fresh ? FadeInDown.delay(t.motion.base + t.motion.fast * index).duration(t.motion.slow) : undefined}
      style={framed ? { ...cardLook(t), padding: t.space.md, gap: t.space.sm } : undefined}
    >
      {children}
    </Animated.View>
  );
}

/** A glyph and a kicker over a block's content, the same heading the scoreboard's stats use. */
export function BlockHead({ glyph, text, aside }: { glyph: GlyphSlot; text: string; aside?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      <Glyph name={glyph} size={t.type.kickerGlyph} color={t.colors.accent} />
      <Kicker style={{ flex: 1 }} numberOfLines={1}>
        {text}
      </Kicker>
      {aside}
    </View>
  );
}

/** The mark beside each workout figure: the headline and the stats beside it. */
export const STAT_GLYPH = {
  sets: 'layers',
  reps: 'layers',
  volume: 'plate',
  exercises: 'dumbbell',
  time: 'timer',
  distance: 'arrow.forward',
} as const satisfies Record<keyof WorkoutStatsView, GlyphSlot>;

/**
 * The recap's headline: the one number the workout is about, lit, with how it moved since the last
 * workout of the same template ("+12% vs 3 Dec"), up in the accent, down or the same plain.
 */
export function Headline({
  glyph,
  label,
  value,
  change,
}: {
  glyph: GlyphSlot;
  label: string;
  value: string;
  /** `up` null: the same as last time, shown plain. */
  change: { text: string; up: boolean | null; when: string } | null;
}) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={[label, value, change ? `${change.text} versus ${change.when}` : null].filter(Boolean).join(', ')} style={{ gap: t.space.xs }}>
      <BlockHead glyph={glyph} text={label} />
      <Figure size={t.type.hero} tone="accent" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={textGlow(t, 'sm')}>
        {value}
      </Figure>
      {change ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
          <View style={{ paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.pill, ...(change.up ? accentFill(t) : { backgroundColor: t.colors.line }) }}>
            <Label tone={change.up ? 'onAccent' : 'ink'} style={{ fontWeight: '700' }}>
              {change.text}
            </Label>
          </View>
          <Label numberOfLines={1} style={{ flexShrink: 1 }}>{`vs ${change.when}`}</Label>
        </View>
      ) : null}
    </View>
  );
}

/** The figures beside a workout's headline: how long it took (`time`, where that is its own), one more, and its PRs with the best medal. */
export function sideStats(stats: WorkoutStatsView, time: string | null, records: Parameters<typeof recordAchievements>[0] & Parameters<typeof bestMedal>[0]): Stat[] {
  const prs = recordAchievements(records).length;
  const medal = bestMedal(records);
  return [
    ...(time != null ? [{ label: 'Time', value: time, icon: 'timer' } satisfies Stat] : []),
    ...supportingStats(stats, 1).map(({ id, ...s }) => ({ ...s, icon: STAT_GLYPH[id] })),
    {
      label: 'PRs',
      value: String(prs),
      icon: 'trophy',
      tone: prs > 0 ? 'accent' : 'ink',
      lead: medal ? { mark: <Medal rank={medal} />, label: `best ${MEDAL_NAMES[medal].toLowerCase()} medal` } : undefined,
    },
  ];
}

/** What a finished workout's panel opens with (recap, feed post): its headline, and two or three more figures beside it. */
export function ScoreFace({ head, side, change }: { head: { id: keyof typeof STAT_GLYPH; label: string; text: string }; side: readonly Stat[]; change: ComponentProps<typeof Headline>['change'] }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, padding: t.space.md }}>
      <View style={{ flex: 1 }}>
        <Headline glyph={STAT_GLYPH[head.id]} label={head.label} value={head.text} change={change} />
      </View>
      <View style={{ flex: 1, gap: t.space.sm }}>
        {side.map((s) => (
          <StatCell key={s.label} stat={s} />
        ))}
      </View>
    </View>
  );
}

/**
 * Where the effort went, one row per exercise: its name and medal, its sets and volume, and a bar as
 * long as its sets against the busiest exercise. Rows open the exercise's page.
 */
export function ExerciseBreakdown({ lines, units, onOpen }: { lines: readonly ExerciseLine[]; units: ResolvedUnits; onOpen: (exerciseId: string) => void }) {
  const t = useTheme();
  return (
    <FormGroup>
      {lines.map((l) => {
        const facts = [`${l.sets} ${l.sets === 1 ? 'set' : 'sets'}`, l.volumeKg ? formatSI(units.load, l.volumeKg) : null].filter(Boolean).join(' · ');
        return (
          <Pressable
            key={l.id}
            accessibilityRole="button"
            accessibilityLabel={[l.name, facts, l.medal ? 'earned a medal' : null].filter(Boolean).join(', ')}
            onPress={() => onOpen(l.exerciseId)}
            style={({ pressed }) => ({ paddingVertical: t.space.md, paddingHorizontal: t.space.md, gap: t.space.sm, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
          >
            <RowLine />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
              {l.medal ? <Medal rank={l.medal} size={16} /> : null}
              <Body weight="500" numberOfLines={1} style={{ flex: 1 }}>
                {l.name}
              </Body>
              <Label numberOfLines={1}>{facts}</Label>
            </View>
            {/* The fill is as long as its sets against the busiest exercise's, on a track in the theme's line. */}
            <View style={{ height: t.effects.rail, borderRadius: t.radius.pill, backgroundColor: t.colors.line }}>
              <View style={{ height: t.effects.rail, borderRadius: t.radius.pill, width: `${l.weight * 100}%`, backgroundColor: t.colors.accent }} />
            </View>
          </Pressable>
        );
      })}
    </FormGroup>
  );
}
