import { useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { formatSI, muscleSlugLabel, type MetricId, type ResolvedUnits, type Workout } from '@swole/shared';
import { catalog } from '../../../../features/exercises/catalog';
import type { CatalogExercise } from '../../../../features/exercises/types';
import { useProfile } from '../../../../features/profile/data';
import { unitFor } from '../../../../features/workout/format';
import { useExerciseHistory } from '../../../../features/workout/history';
import { useTransitionReady } from '../../../../lib/useTransitionReady';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { Drawer } from '../../../../ui/drawer/Drawer';
import { Skeleton } from '../../../../ui/Skeleton';
import { Tabs } from '../../../../ui/Tabs';
import { Body, Display, Label } from '../../../../ui/Text';

type Tab = 'about' | 'stats' | 'history';

/**
 * Exercise info drawer: About (how-to, photo, target muscles), Stats (placeholder: separate
 * feature), History (every finished workout that had it). Opened from the (i) on a workout card,
 * and later from add/replace and the exercises page.
 *
 * Stats and history belong to ONE lifter: `user` (defaults to the signed-in user). The header
 * says whose they are, so when friends can open each other's exercises it is never ambiguous.
 */
export default function ExerciseInfo() {
  const t = useTheme();
  const { id, user } = useLocalSearchParams<{ id: string; user?: string }>();
  const { userId } = useUserScope();
  const { me } = useProfile();
  const ex = catalog.get(id);
  const [tab, setTab] = useState<Tab>('about');
  const ready = useTransitionReady(400);
  const mine = !user || user === userId;
  const owner = mine ? 'Your' : 'Their';

  return (
    <Drawer
      header={
        <View style={{ gap: t.space.sm }}>
          <Label>{ex?.equipment.join(' · ') ?? 'Exercise'}</Label>
          <Display size={24} numberOfLines={2}>
            {ex?.name ?? 'Unknown exercise'}
          </Display>
          <Tabs
            tabs={[
              { key: 'about', label: 'About' },
              { key: 'stats', label: `${owner} stats` },
              { key: 'history', label: `${owner} history` },
            ]}
            value={tab}
            onChange={setTab}
          />
        </View>
      }
    >
      <ScrollView contentContainerStyle={{ padding: t.space.lg, gap: t.space.lg }}>
        {!ex ? (
          <Body tone="muted">This exercise is not in the catalog.</Body>
        ) : tab === 'about' ? (
          <About ex={ex} />
        ) : tab === 'stats' ? (
          <Body tone="muted">
            1RM, best set, volume and duration trends for {mine ? 'you' : `@${user}`} land here with the stats feature.
          </Body>
        ) : !mine ? (
          <Body tone="muted">Other lifters' history comes with friends.</Body>
        ) : ready ? (
          <History exercise={ex} who={me.profile.username ?? 'you'} />
        ) : (
          <Skeleton width="100%" height={120} />
        )}
      </ScrollView>
    </Drawer>
  );
}

function About({ ex }: { ex: CatalogExercise }) {
  const t = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const top = [...ex.muscles].sort((a, b) => b.share - a.share);
  const max = top[0]?.share ?? 1;
  return (
    <>
      {ex.imageUrl && !imageFailed ? (
        <Image
          onError={() => setImageFailed(true)}
          source={ex.imageUrl}
          contentFit="cover"
          transition={150}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: t.radius.sm, backgroundColor: t.colors.skeleton }}
          accessibilityLabel={`${ex.name} demonstration`}
        />
      ) : null}
      <View style={{ gap: t.space.sm }}>
        <Label>Target muscles</Label>
        {top.map((m) => (
          <View key={m.slug} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Body style={{ fontSize: 14 }}>{muscleSlugLabel(m.slug)}</Body>
              <Label>{Math.round(m.share * 100)}%</Label>
            </View>
            <View style={{ height: 6, backgroundColor: t.colors.skeleton }}>
              <View style={{ height: 6, width: `${Math.max(4, (m.share / max) * 100)}%`, backgroundColor: t.colors.accent, opacity: 0.35 + 0.65 * (m.share / max) }} />
            </View>
          </View>
        ))}
        <Label style={{ marginTop: 4 }}>3D body view comes here</Label>
      </View>
      {ex.description ? (
        <View style={{ gap: t.space.sm }}>
          <Label>How to</Label>
          <Body>{ex.description}</Body>
        </View>
      ) : null}
    </>
  );
}

function History({ exercise, who }: { exercise: CatalogExercise; who: string }) {
  const t = useTheme();
  const { units } = useProfile();
  const workouts = useExerciseHistory(exercise.id);
  if (workouts.length === 0) return <Body tone="muted">No finished workouts with this exercise yet. Log it once and every session shows up here.</Body>;
  return (
    <View style={{ gap: t.space.lg }}>
      <Label>
        @{who} · {workouts.length} {workouts.length === 1 ? 'session' : 'sessions'}
      </Label>
      {workouts.map((w) => (
        <Session key={w.id} workout={w} exerciseId={exercise.id} units={units} />
      ))}
    </View>
  );
}

function Session({ workout: w, exerciseId, units }: { workout: Workout; exerciseId: string; units: ResolvedUnits }) {
  const t = useTheme();
  const date = new Date(w.startedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const entries = w.exercises.filter((e) => e.exerciseId === exerciseId);
  return (
    <View style={{ gap: t.space.sm, borderTopWidth: 1, borderColor: t.colors.line, paddingTop: t.space.md }}>
      <Label>{date}</Label>
      <Body weight="700">{w.name}</Body>
      {entries.map((e) => {
        const done = e.sets.filter((s) => s.doneAt);
        return (
          <View key={e.id} style={{ gap: 4 }}>
            {done.length === 0 ? <Body tone="muted">No sets finished</Body> : null}
            {done.map((s, i) => (
              <View key={s.id} style={{ flexDirection: 'row', gap: t.space.md }}>
                <Label style={{ width: 24 }}>{i + 1}</Label>
                <Body style={{ fontVariant: ['tabular-nums'] }}>{setLine(e.metrics, s.values, e, units)}</Body>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function setLine(metrics: readonly MetricId[], values: Partial<Record<MetricId, number>>, e: Parameters<typeof unitFor>[1], units: ResolvedUnits) {
  return metrics
    .map((m) => {
      const v = values[m];
      if (v == null) return null;
      const u = unitFor(m, e, units);
      return u == null ? `${v} ${m}` : formatSI(u, v);
    })
    .filter(Boolean)
    .join(' × ');
}
