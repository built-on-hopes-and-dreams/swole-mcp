import { CATEGORY_OPTIONS, EQUIPMENT_OPTIONS } from './options';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { KeyboardSpace } from '../../ui/keyboard/KeyboardSpace';
import { AgentAdding } from '../live/AgentAdding';
import { AgentField } from '../live/AgentField';
import { AgentRow } from '../live/AgentRow';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  MOVEMENT_PATTERNS,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  categoryLabel,
  equipmentLabel,
  movementPatternLabel,
  muscleGroup,
  type CategoryId,
  type EquipmentId,
  type ExerciseSummary,
  type MovementPatternId,
  type MuscleGroupId,
} from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { PageList } from '../../ui/PageList';
import { Chip } from '../../ui/Chip';
import { ChipRow } from '../../ui/ChipRow';
import { FilterChip, ToggleChip } from '../../ui/FilterChip';
import { IconButton } from '../../ui/IconButton';
import { SearchField } from '../../ui/SearchField';
import { Sparkline } from '../../ui/Sparkline';
import { SuggestionChip } from '../../ui/SuggestionChip';
import { GroupSlice } from '../../ui/FormGroup';
import { NavRow } from '../../ui/NavRow';
import { Heading, Section } from '../../ui/Section';
import { Body, Label } from '../../ui/Text';
import { inParts } from '../../lib/whenIdle';
import { useExercises, useExerciseStats, useFavorites } from './catalog';
import type { LibraryExercise } from './library';
import { exerciseGlyph, exerciseLine, historyLine } from './present';
import {
  NO_FILTERS,
  NO_SESSION,
  allExercises,
  emptyBox,
  firstOf,
  hasFilters,
  narrow,
  narrowings,
  readySearch,
  searchExercises,
  type ExerciseFilters,
  type Narrowing,
  type SearchContext,
  type SearchMode,
  type SessionContext,
} from './search';

const MUSCLE_OPTIONS = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const PATTERN_OPTIONS = MOVEMENT_PATTERNS.filter((p) => p.id !== 'other').map((p) => ({ value: p.id, label: p.label }));

type Item = { kind: 'header'; key: string; title: string } | { kind: 'row'; key: string; ex: LibraryExercise; first: boolean; last: boolean };
/** A named group of rows; nothing when it has none. */
const group = (key: string, title: string, list: readonly LibraryExercise[]): Item[] =>
  list.length === 0
    ? []
    : [{ kind: 'header', key: `h-${key}`, title }, ...list.map((ex, i): Item => ({ kind: 'row', key: `${key}-${ex.id}`, ex, first: i === 0, last: i === list.length - 1 }))];

const narrowLabel = (by: Narrowing) => (by.kind === 'muscle' ? muscleGroup(by.id).label : equipmentLabel(by.id));

const count = (n: number) => `${n} ${n === 1 ? 'exercise' : 'exercises'}`;

/** Filters the single-value pickers can't show: a second value of a kind. */
function extraFilters(f: ExerciseFilters): { label: string; remove: (f: ExerciseFilters) => ExerciseFilters }[] {
  const out: { label: string; remove: (f: ExerciseFilters) => ExerciseFilters }[] = [];
  const without = <T,>(list: readonly T[], v: T) => list.filter((x) => x !== v);
  for (const v of f.muscles.slice(1)) out.push({ label: muscleGroup(v).label, remove: (x) => ({ ...x, muscles: without(x.muscles, v) }) });
  for (const v of f.equipment.slice(1)) out.push({ label: equipmentLabel(v), remove: (x) => ({ ...x, equipment: without(x.equipment, v) }) });
  for (const v of f.categories.slice(1)) out.push({ label: categoryLabel(v), remove: (x) => ({ ...x, categories: without(x.categories, v) }) });
  for (const v of f.patterns.slice(1)) out.push({ label: movementPatternLabel(v), remove: (x) => ({ ...x, patterns: without(x.patterns, v) }) });
  return out;
}

/**
 * Search, filters and the list of exercises: the add/replace picker and Library > Exercises use the
 * same one. What was found can be narrowed with a tap on gear or a muscle that some of it has. With an empty box it shows
 * suggestions for the workout, favourites and recent exercises above the full list.
 */
export function ExerciseList({
  onSelect,
  onInfo,
  onCreate,
  mode,
  replacing,
  session = NO_SESSION,
  showStar,
  padded = true,
}: {
  onSelect: (ex: LibraryExercise) => void;
  /** Picker only: the (i) on each row opens the details. */
  onInfo?: (ex: LibraryExercise) => void;
  /** Nothing matched: make it, named after the search. (Making one at any time is the page's own button.) */
  onCreate: (name: string) => void;
  mode: SearchMode;
  replacing?: LibraryExercise;
  /** Adding: what the workout or template already holds. */
  session?: SessionContext;
  /** Library: a star on each row to favourite in place. */
  showStar?: { toggle: (ex: LibraryExercise, on: boolean) => void };
  /** False when the screen around it already pads the sides. */
  padded?: boolean;
}) {
  const t = useTheme();
  const all = useExercises();
  const stats = useExerciseStats();
  const favorites = useFavorites();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ExerciseFilters>(NO_FILTERS);
  const q = useDeferredValue(query);

  const ctx = useMemo<SearchContext>(() => {
    const sessions = new Map<string, number>();
    const lastDone = new Map<string, string>();
    for (const [id, s] of stats) {
      sessions.set(id, s.sessions);
      if (s.lastAt) lastDone.set(id, s.lastAt);
    }
    return { mode, favorites, sessions, lastDone, replacing, session, now: Date.now() };
  }, [mode, favorites, stats, replacing, session]);

  const typed = q.trim();
  useEffect(() => inParts(readySearch(all)), [all]);
  const found = useMemo(() => (typed ? searchExercises(all, typed, filters, ctx) : null), [all, typed, filters, ctx]);
  /** The only one it finds is the one being replaced, which the list leaves out. */
  const onlyItself = useMemo(() => found?.length === 0 && replacing !== undefined && searchExercises(all, typed, filters, { ...ctx, replacing: undefined }).length > 0, [found, replacing, all, typed, filters, ctx]);
  const narrower = useMemo(() => (found ? narrowings(found, filters) : []), [found, filters]);
  const items = useMemo<Item[]>(() => {
    if (found) return group('found', count(found.length), found);
    const box = emptyBox(all, filters, ctx);
    const rest = allExercises(all, filters, ctx);
    const above = [
      ...group('suggested', mode === 'replace' ? 'Similar' : 'Suggested for this workout', box.suggested),
      ...group('favorites', 'Favourites', box.favorites),
      ...group('recent', 'Recent', box.recent),
    ];
    return [...above, ...group('all', hasFilters(filters) ? count(rest.length) : 'All exercises', rest)];
  }, [found, all, filters, ctx, mode]);

  const set = <K extends keyof ExerciseFilters>(k: K, v: ExerciseFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const asked = useMemo(() => JSON.stringify([typed, filters]), [typed, filters]);
  const extras = useMemo(() => extraFilters(filters), [filters]);
  // The list catches up a moment after the typing: fade the old results so they never pass for the new ones.
  const stale = q !== query;
  const renderItem = useCallback(
    ({ item }: { item: Item }) =>
      item.kind === 'header' ? (
        <View style={{ marginTop: t.space.md, marginBottom: t.space.sm }}>
          <Heading title={item.title} />
        </View>
      ) : (
        <GroupSlice first={item.first} last={item.last}>
          <AgentRow root="exercises" id={item.ex.id}>
            <ExerciseRow ex={item.ex} summary={stats.get(item.ex.id)} favorite={favorites.has(item.ex.id)} onPress={onSelect} onInfo={onInfo} onStar={showStar?.toggle} />
          </AgentRow>
        </GroupSlice>
      ),
    [t, stats, favorites, onSelect, onInfo, showStar?.toggle],
  );

  const bleed = padded ? t.space.lg : 0;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: bleed, gap: t.space.sm, paddingBottom: t.space.sm }}>
        <SearchField value={query} onChangeText={setQuery} placeholder="Name, muscle, equipment…" accessibilityLabel="Search exercises" />
        {/* Filters on one line and suggestions on one more, each scrolling sideways (ADR 0039). */}
        <ChipRow bleed={bleed} accessibilityLabel="Filters">
          <ToggleChip label="Favourites" glyph="star" on={filters.favorites} onChange={(v) => set('favorites', v)} />
          <ToggleChip label="Yours" on={filters.mine} onChange={(v) => set('mine', v)} />
          <FilterChip<MuscleGroupId> label="Muscle" value={filters.muscles[0] ?? null} options={MUSCLE_OPTIONS} onChange={(v) => set('muscles', firstOf(filters.muscles, v))} />
          <FilterChip<EquipmentId> label="Equipment" value={filters.equipment[0] ?? null} options={EQUIPMENT_OPTIONS} onChange={(v) => set('equipment', firstOf(filters.equipment, v))} />
          <FilterChip<CategoryId> label="Type" value={filters.categories[0] ?? null} options={CATEGORY_OPTIONS} onChange={(v) => set('categories', firstOf(filters.categories, v))} />
          <FilterChip<MovementPatternId> label="Movement" value={filters.patterns[0] ?? null} options={PATTERN_OPTIONS} onChange={(v) => set('patterns', firstOf(filters.patterns, v))} />
        </ChipRow>
        {extras.length + narrower.length > 0 ? (
          <ChipRow bleed={bleed} accessibilityLabel="Suggested filters">
            {extras.map((x) => (
              <Chip key={`x-${x.label}`} label={x.label} glyph="close" active accessibilityLabel={`Remove filter ${x.label}`} onPress={() => setFilters(x.remove)} />
            ))}
            {narrower.map((by) => (
              <SuggestionChip key={`${by.kind}:${by.id}`} label={narrowLabel(by)} onApply={() => setFilters((f) => narrow(f, by))} />
            ))}
          </ChipRow>
        ) : null}
      </View>
      <PageList
        of={asked}
        data={items}
        keyExtractor={(i) => i.key}
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
        style={{ opacity: stale ? 0.4 : 1 }}
        contentContainerStyle={{ paddingHorizontal: padded ? t.space.lg : 0 }}
        renderItem={renderItem}
        ListHeaderComponent={<AgentAdding root="exercises" thing="an exercise" />}
        ListFooterComponent={KeyboardSpace}
        ListEmptyComponent={
          // Only an empty search hands its words over as the new exercise's name.
          <View style={{ marginTop: t.space.lg }}>
            {onlyItself ? (
              <Body tone="muted">{`Only ${replacing!.name} matches, the one you're replacing.`}</Body>
            ) : (
              <Section title={typed ? `No exercise matches “${typed}”` : 'No exercise matches these filters'}>
                <NavRow glyph="plus" tone="accent" title={typed ? `Create “${typed}”` : 'New exercise'} onPress={() => !stale && onCreate(typed)} />
              </Section>
            )}
          </View>
        }
      />
    </View>
  );
}

const ExerciseRow = memo(function ExerciseRow({
  ex,
  summary,
  favorite,
  onPress,
  onInfo,
  onStar,
}: {
  ex: LibraryExercise;
  summary: ExerciseSummary | undefined;
  favorite: boolean;
  onPress: (ex: LibraryExercise) => void;
  onInfo?: (ex: LibraryExercise) => void;
  onStar?: (ex: LibraryExercise, on: boolean) => void;
}) {
  const t = useTheme();
  const history = historyLine(summary);
  const points = summary?.progress.points.map((p) => p.value) ?? [];
  // An agent's change to the favourite (through MCP) lights the star.
  const starField = { root: 'exercise_preferences', id: ex.id, field: { tbl: 'exercise_preferences', col: 'favorite' }, what: 'exercise' } as const;
  const starred = favorite && !onStar;
  return (
    <NavRow badge={exerciseGlyph(ex)}
      title={ex.name}
      detail={exerciseLine(ex)}
      onPress={() => onPress(ex)}
      accessoryLabel={[history, summary?.lastMedal ? `${MEDAL_NAMES[summary.lastMedal].toLowerCase()} medal last time` : null, starred ? 'favourite' : null].filter(Boolean).join(', ')}
      below={
        history || starred ? (
          <>
            {starred ? (
              <AgentField {...starField}>
                <Glyph name="star.filled" size={14} color={t.colors.accent} />
              </AgentField>
            ) : null}
            {history ? <Label>{history}</Label> : null}
            {/* A record in its latest session (ADR 0024). */}
            {summary?.lastMedal ? <Medal rank={summary.lastMedal} size={16} /> : null}
            {points.length >= 2 ? <Sparkline values={points} width={48} /> : null}
          </>
        ) : undefined
      }
      end={
        onStar ? (
          <AgentField {...starField}>
            <IconButton glyph={favorite ? 'star.filled' : 'star'} size={18} accessibilityLabel={favorite ? `Unfavourite ${ex.name}` : `Favourite ${ex.name}`} onPress={() => onStar(ex, !favorite)} />
          </AgentField>
        ) : onInfo ? (
          <IconButton glyph="info" size={18} accessibilityLabel={`About ${ex.name}`} onPress={() => onInfo(ex)} />
        ) : undefined
      }
    />
  );
});
