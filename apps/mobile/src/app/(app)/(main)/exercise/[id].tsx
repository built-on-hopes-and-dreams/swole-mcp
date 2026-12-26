import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { UNITS, equipmentLabel, formatSI, metric, unitChoicesFor, usableUnits, type MetricId, type ResolvedUnits, type UnitId, type Workout } from '@swole/shared';
import { useExercise, useExercisePref, useExerciseStats, useFavorites } from '../../../../features/exercises/catalog';
import { exerciseImageUrl } from '../../../../features/exercises/images';
import { climbsOf, ruleLine, styleOf, typeName } from '../../../../features/exercises/progression';
import { shortDate } from '../../../../features/exercises/present';
import { AgentRow } from '../../../../features/live/AgentRow';
import type { CatalogExercise } from '../../../../features/exercises/types';
import { useProfile } from '../../../../features/profile/data';
import { DEFAULT_REST_SEC, REST_MAX_SEC, unitFor } from '../../../../features/workout/format';
import { useTimers } from '../../../../features/workout/timers';
import { useExerciseHistory } from '../../../../features/workout/history';
import { env } from '../../../../lib/env';
import { useTransitionReady } from '../../../../lib/useTransitionReady';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { useLiveMarkView } from '../../../../data/useMarks';
import { tagHolder, type FieldMark } from '../../../../data/marks';
import { WORKOUT, planFields } from '../../../../features/live/fields';
import { AgentEditScope, AgentEditTop, LiveMark } from '../../../../ui/AgentEdit';
import { Drawer, DrawerScroll, useDrawer } from '../../../../ui/drawer/Drawer';
import { IconButton } from '../../../../ui/IconButton';
import { StatStrip } from '../../../../ui/StatStrip';
import { Skeleton } from '../../../../ui/Skeleton';
import { SwipePages } from '../../../../ui/pages/SwipePages';
import { Tabs } from '../../../../ui/Tabs';
import { Section } from '../../../../ui/Section';
import { GroupRow } from '../../../../ui/FormGroup';
import { DurationField } from '../../../../ui/DurationField';
import { Body, Display, Label } from '../../../../ui/Text';
import { Card } from '../../../../ui/Card';
import { cardLook } from '../../../../ui/energy';
import { Medal } from '../../../../ui/Medal';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { NoteField } from '../../../../ui/NoteField';
import { SelectField } from '../../../../ui/SelectField';
import { MuscleSummary } from '../../../../features/workout/MuscleSummary';
import { PerformanceStats } from '../../../../features/performance/PerformanceStats';

type Tab = 'about' | 'stats' | 'history';

/** The star: the favourite column of your settings for the exercise. */
const FAVORITE: FieldMark = { tbl: 'exercise_preferences', col: 'favorite' };

/**
 * Exercise info drawer: About (how-to, photo, target muscles; Edit for your own), Stats (summary
 * and trend from the stats cache), History (every finished workout that had it). The star in the
 * header favourites it. A sideways swipe or a tap on its tab opens each (ADR 0066). Opened from a workout card, the add/replace picker and Library > Exercises.
 *
 * Stats and history belong to ONE lifter: `user` (defaults to the signed-in user). The header
 * says whose they are, so when friends can open each other's exercises it is never ambiguous.
 */
export default function ExerciseInfo() {
  const t = useTheme();
  const { id, user } = useLocalSearchParams<{ id: string; user?: string }>();
  const { userId, library, marks } = useUserScope();
  const { profile } = useProfile();
  const ex = useExercise(id);
  // An agent's change shows live: on your own exercise (the document) and on your settings for it.
  const agent = useLiveMarkView(marks, 'exercises', ex?.custom ? id : null);
  const prefAgent = useLiveMarkView(marks, 'exercise_preferences', id);
  const favorite = useFavorites().has(id);
  const [tab, setTab] = useState<Tab>('about');
  const ready = useTransitionReady(400);
  const mine = !user || user === userId;
  const owner = mine ? 'Your' : 'Their';
  // Your settings for this exercise show in full only on About. On the other tabs only the star
  // shows them, so a change to the rest goes in the header's bar.
  const star = !!ex && mine && !ex.deleted;
  const prefLine =
    tab === 'about' || !mine
      ? []
      : [
          {
            editing: prefAgent.editing,
            edited: prefAgent.shown && tagHolder(star ? [FAVORITE] : [], prefAgent.shown.changes) === null ? prefAgent.shown : null,
          },
        ];

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="exercise" bar={false} style={StyleSheet.absoluteFill}>
      <Drawer
        scroll="pages"
        header={
          <View style={{ gap: t.space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm }}>
              <LiveMark field={[{ tbl: 'exercises', col: 'name' }, { tbl: 'exercise_equipment' }]} style={{ flex: 1, gap: t.space.sm }}>
                <Label>{ex ? [...ex.equipment.map(equipmentLabel), ex.custom ? 'Yours' : null, ex.deleted ? 'Deleted' : null].filter(Boolean).join(' · ') || 'Exercise' : 'Exercise'}</Label>
                <Display size={24} numberOfLines={2}>
                  {ex?.name ?? 'Unknown exercise'}
                </Display>
              </LiveMark>
              {star ? (
                <AgentEditScope editing={prefAgent.editing} shown={prefAgent.shown} what="exercise" bar={false} announce={tab !== 'about'}>
                  <LiveMark field={FAVORITE}>
                    <IconButton
                      glyph={favorite ? 'star.filled' : 'star'}
                      accessibilityLabel={favorite ? 'Remove from favourites' : 'Add to favourites'}
                      accessibilityState={{ selected: favorite }}
                      onPress={() => library.setFavorite(ex.id, !favorite)}
                    />
                  </LiveMark>
                </AgentEditScope>
              ) : null}
            </View>
            <Tabs
              tabs={[
                { key: 'about', label: 'About' },
                { key: 'stats', label: `${owner} stats` },
                { key: 'history', label: `${owner} history` },
              ]}
              value={tab}
              onChange={setTab}
            />
            <AgentEditTop also={prefLine} />
          </View>
        }
      >
        {ex ? (
          <SwipePages
            value={tab}
            onChange={setTab}
            ready={ready}
            pages={[
              {
                key: 'about',
                render: () => (
                  <Page>
                    <About ex={ex} />
                    {mine && !ex.deleted ? (
                      // Your settings are a document of their own (exercise_pref); the star above shows `favorite`.
                      <AgentEditScope editing={prefAgent.editing} shown={prefAgent.shown} what="exercise" placed={[FAVORITE]} announce={tab === 'about'}>
                        <Settings ex={ex} />
                      </AgentEditScope>
                    ) : null}
                  </Page>
                ),
              },
              { key: 'stats', render: () => <Page>{mine ? <Stats exercise={ex} ready={ready} /> : <Theirs />}</Page> },
              { key: 'history', render: () => <Page>{!mine ? <Theirs /> : ready ? <History exercise={ex} who={profile.username ?? 'you'} /> : <Skeleton width="100%" height={120} />}</Page> },
            ]}
          />
        ) : (
          <Page>
            <Body tone="muted">This exercise is not in your library.</Body>
          </Page>
        )}
      </Drawer>
    </AgentEditScope>
  );
}

/** One tab's page: it scrolls by itself, so it keeps its place while you look at another. */
function Page({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <DrawerScroll>
      <View style={{ padding: t.space.lg, gap: t.space.lg }}>{children}</View>
    </DrawerScroll>
  );
}

const Theirs = () => <Body tone="muted">Other lifters' stats and history come with friends.</Body>;

function Stats({ exercise, ready }: { exercise: CatalogExercise; ready: boolean }) {
  const t = useTheme();
  const { units } = useProfile();
  const s = useExerciseStats().get(exercise.id);
  const drawer = useDrawer();
  const navigation = useNavigation();
  // Back to the running workout from the chart: slide the drawer down, then go back to the workout
  // if it's in the stack under this page, or open it if this page came from somewhere else.
  const resume = () => {
    const under = navigation.getState()?.routes.some((r) => r.name === 'workout/active');
    drawer.close(() => (under ? router.dismissTo('/workout/active') : router.push('/workout/active')));
  };
  // No finished sets yet: a workout in progress can still put its first point on the chart.
  if (!s)
    return (
      <View style={{ gap: t.space.lg }}>
        {ready ? (
          <PerformanceStats exerciseId={exercise.id} onResume={resume} empty={<Body tone="muted">No finished sets yet</Body>} />
        ) : (
          <Body tone="muted">No finished sets yet</Body>
        )}
      </View>
    );
  const medals = s.medals.gold + s.medals.silver + s.medals.bronze;
  return (
    <View style={{ gap: t.space.lg }}>
      {/* Records (ADR 0024): every chartable metric, tappable sessions, current, best and top 3. */}
      {ready ? <PerformanceStats exerciseId={exercise.id} onResume={resume} /> : <Skeleton width="100%" height={260} />}
      <Card>
      {medals ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.lg }}>
          <Label>Medals</Label>
          {s.medals.gold ? <Medal rank={1} size={18} count={s.medals.gold} /> : null}
          {s.medals.silver ? <Medal rank={2} size={18} count={s.medals.silver} /> : null}
          {s.medals.bronze ? <Medal rank={3} size={18} count={s.medals.bronze} /> : null}
        </View>
      ) : null}
      <StatStrip
        stats={[
          { label: 'Sessions', value: String(s.sessions) },
          { label: 'Sets', value: String(s.sets) },
          ...(s.progress.kind === 'e1rm'
            ? [{ label: 'Volume', value: formatSI(units.load, s.volumeKg) }]
            : exercise.metrics.includes('reps')
              ? [{ label: 'Reps', value: String(s.reps) }]
              : []),
        ]}
      />
      <StatStrip
        stats={[
          { label: 'First', value: shortDate(s.firstAt) },
          { label: 'Last', value: shortDate(s.lastAt) },
        ]}
      />
      </Card>
    </View>
  );
}

function About({ ex }: { ex: CatalogExercise }) {
  const t = useTheme();
  const drawer = useDrawer();
  const photo = useLoadedImage(exerciseImageUrl(ex.imagePath, env.supabaseUrl));
  const { library } = useUserScope();
  const replacement = ex.deleted && ex.replacedBy ? library.get(ex.replacedBy) : undefined;
  return (
    <>
      {replacement ? (
        // A retired catalogue exercise names the one that took its place (design doc: replaced_by).
        <NavList>
          <NavRow glyph="swap" title={`Replaced by ${replacement.name}`} onPress={() => router.replace({ pathname: '/exercise/[id]', params: { id: replacement.id } })} />
        </NavList>
      ) : null}
      {ex.custom && !ex.deleted ? (
        <NavList>
          <NavRow title="Edit exercise" onPress={() => drawer.close(() => router.push({ pathname: '/exercise/edit', params: { id: ex.id } }))} />
        </NavList>
      ) : null}
      <LiveMark field={{ tbl: 'exercise_muscles' }}>
        <MuscleSummary muscles={ex.muscles} title="Muscles it works" />
      </LiveMark>
      {ex.description ? (
        <LiveMark field={{ tbl: 'exercises', col: 'description' }} style={{ gap: t.space.sm }}>
          <Label>How to</Label>
          <Body>{ex.description}</Body>
        </LiveMark>
      ) : null}
      {photo ? (
        <Image
          source={photo}
          cachePolicy="memory-disk"
          contentFit="cover"
          transition={150}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: t.radius.lg }}
          accessibilityLabel={`${ex.name} demonstration`}
        />
      ) : null}
    </>
  );
}

/**
 * "Your settings" for this exercise (design doc, exercise_prefs): a pinned note shown on it in every
 * workout, the unit each column starts in and the rest after each set. Units and rest are copied
 * into a workout or template when the exercise is added, so changing them never rewrites history.
 */
function Settings({ ex }: { ex: CatalogExercise }) {
  const t = useTheme();
  const { library } = useUserScope();
  const { units } = useProfile();
  const pref = useExercisePref(ex.id);
  const columns = ex.metrics.filter((m) => unitChoicesFor(m).length > 0);
  const rest = pref?.restSec ?? null;
  const drawer = useDrawer();
  const timers = useTimers();
  return (
    <Section title="Your settings">
      <LiveMark field={{ tbl: 'exercise_preferences', col: 'note' }}>
        <GroupRow>
        <NoteField
          value={pref?.note ?? ''}
          // Typing stays in the field; the note is saved once, when the field closes.
          onType={() => {}}
          onCommit={(note) => note !== (pref?.note ?? '') && library.setPref(ex.id, { note })}
          placeholder="Pinned note"
        />
        </GroupRow>
      </LiveMark>
      {columns.map((m) => {
        const own = (usableUnits(pref?.units ?? {}, [m])[m] as UnitId | undefined) ?? null;
        const profile = units[metric(m).quantity as keyof ResolvedUnits];
        return (
          <LiveMark key={m} field={{ tbl: 'exercise_preference_units', key: { metric_id: m } }}>
            <SelectField<string>
              label={`${metric(m).label} in`}
              value={own ?? ''}
              options={[
                { value: '', label: 'Your usual unit', detail: UNITS[profile as UnitId].symbol },
                ...unitChoicesFor(m).map((u) => ({ value: u, label: UNITS[u as UnitId].label, detail: UNITS[u as UnitId].symbol })),
              ]}
              onChange={(u) => {
                const next = { ...pref?.units };
                if (u) next[m] = u;
                else delete next[m];
                library.setPref(ex.id, { units: next });
              }}
            />
          </LiveMark>
        );
      })}
      {climbsOf(ex).length ? (
        <LiveMark field={[{ tbl: 'exercise_progressions' }, { tbl: 'exercise_progression_sets' }]}>
            <NavRow
              title={pref?.progression ? typeName(styleOf(pref.progression), pref.progression.climb) : 'Progression'}
              detail={pref?.progression ? ruleLine(pref.progression, ex, units, usableUnits(pref.units, ex.metrics) as Partial<Record<string, UnitId>>) : undefined}
              onPress={() => drawer.close(() => router.push({ pathname: '/exercise/progression', params: { id: ex.id } }))}
            />
        </LiveMark>
      ) : null}
      {ex.metrics.includes('duration') ? (
        <LiveMark field={{ tbl: 'exercise_timers' }}>
          <SelectField<string>
            label="Timer"
            value={pref?.timerId ?? ''}
            options={[{ value: '', label: 'Ask first' }, ...timers.map((x) => ({ value: x.id, label: x.name }))]}
            onChange={(timerId) => library.setPref(ex.id, { timerId: timerId || null })}
          />
          <NavRow title="Timers" onPress={() => drawer.close(() => router.push('/workout/timers'))} />
        </LiveMark>
      ) : null}
      <LiveMark field={{ tbl: 'exercise_preferences', col: 'rest_s' }}>
        <DurationField label="Rest" value={rest} start={DEFAULT_REST_SEC} maxSec={REST_MAX_SEC} none="None" onChange={(restSec) => library.setPref(ex.id, { restSec })} />
      </LiveMark>
    </Section>
  );
}

/**
 * The photo's URL once it is downloaded, else null: the drawer shows no empty box while it loads,
 * offline, or when the link is dead. The photo sits last, so text never jumps when it arrives.
 */
function useLoadedImage(url: string | null): string | null {
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    Image.prefetch(url, 'memory-disk')
      .then((ok) => live && ok && setReady(url))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  return ready === url ? ready : null;
}

function History({ exercise, who }: { exercise: CatalogExercise; who: string }) {
  const t = useTheme();
  const { units } = useProfile();
  const workouts = useExerciseHistory(exercise.id);
  if (workouts.length === 0) return <Body tone="muted">No finished workouts yet</Body>;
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
    <AgentRow root="workouts" id={w.id} only={[WORKOUT.name, WORKOUT.startedAt, ...entries.flatMap((e) => planFields('workout').exercise(e.id))]} style={{ gap: t.space.sm, padding: t.space.md, ...cardLook(t) }}>
      <Label>{date}</Label>
      <Body weight="500">{w.name}</Body>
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
    </AgentRow>
  );
}

function setLine(metrics: readonly MetricId[], values: Partial<Record<MetricId, number>>, e: Parameters<typeof unitFor>[1], units: ResolvedUnits) {
  return metrics
    .map((m) => {
      const v = values[m];
      if (v == null) return null;
      const u = unitFor(m, e, units);
      if (u == null) return m === 'reps' ? `${v} reps` : `${metric(m).label} ${v}`;
      return `${m === 'added_load' ? '+' : m === 'assistance' ? '−' : ''}${formatSI(u, v, true)}`;
    })
    .filter(Boolean)
    .join(' × ');
}
