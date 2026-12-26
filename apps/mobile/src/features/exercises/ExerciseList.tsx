import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { KeyboardSpace } from '../../ui/keyboard/KeyboardSpace';
import { AgentAdding } from '../live/AgentAdding';
import { AgentField } from '../live/AgentField';
import { AgentRow } from '../live/AgentRow';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  CATEGORIES,
  EQUIPMENT,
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
import { useExercises, useExerciseStats, useFavorites } from './catalog';
import { useQueryMeaning } from './MeaningSearch';
import { useModel } from '../models/registry';
import { useAssistantChips } from './AssistantSearch';
import { useAssistant } from './useAssistant';
import type { LibraryExercise } from './library';
import { exerciseLine, historyLine } from './present';
import {
  NO_FILTERS,
  NO_SESSION,
  chipKey,
  chipsOf,
  emptyBox,
  exerciseRanker,
  hasFilters,
  readQuery,
  tapChip,
  firstOf,
  shownChips,
  crossOutChip,
  wantedText,
  type ExerciseFilters,
  type SearchContext,
  type SearchMode,
  type SessionContext,
  type SuggestedChip,
} from './search';

const MUSCLE_OPTIONS = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
const PATTERN_OPTIONS = MOVEMENT_PATTERNS.filter((p) => p.id !== 'other').map((p) => ({ value: p.id, label: p.label }));

type Item = { kind: 'header'; key: string; title: string } | { kind: 'row'; key: string; ex: LibraryExercise; first: boolean; last: boolean };
/** A named group of rows; nothing when it has none. */
const group = (key: string, title: string, list: readonly LibraryExercise[]): Item[] =>
  list.length === 0
    ? []
    : [{ kind: 'header', key: `h-${key}`, title }, ...list.map((ex, i): Item => ({ kind: 'row', key: `${key}-${ex.id}`, ex, first: i === 0, last: i === list.length - 1 }))];

export function chipLabel(c: SuggestedChip): string {
  const name =
    c.kind === 'muscle' ? muscleGroup(c.id).label : c.kind === 'equipment' ? equipmentLabel(c.id) : c.kind === 'category' ? categoryLabel(c.id) : movementPatternLabel(c.id);
  return c.avoid ? `No ${name.toLowerCase()}` : name;
}

const count = (n: number) => `${n} ${n === 1 ? 'exercise' : 'exercises'}`;

/** Strict filters the single-value pickers can't show: a second value of a kind, and avoids. */
function extraFilters(f: ExerciseFilters): { label: string; remove: (f: ExerciseFilters) => ExerciseFilters }[] {
  const out: { label: string; remove: (f: ExerciseFilters) => ExerciseFilters }[] = [];
  const without = <T,>(list: readonly T[], v: T) => list.filter((x) => x !== v);
  for (const v of f.muscles.slice(1)) out.push({ label: muscleGroup(v).label, remove: (x) => ({ ...x, muscles: without(x.muscles, v) }) });
  for (const v of f.equipment.slice(1)) out.push({ label: equipmentLabel(v), remove: (x) => ({ ...x, equipment: without(x.equipment, v) }) });
  for (const v of f.categories.slice(1)) out.push({ label: categoryLabel(v), remove: (x) => ({ ...x, categories: without(x.categories, v) }) });
  for (const v of f.patterns.slice(1)) out.push({ label: movementPatternLabel(v), remove: (x) => ({ ...x, patterns: without(x.patterns, v) }) });
  for (const v of f.exclude.equipment)
    out.push({ label: `No ${equipmentLabel(v).toLowerCase()}`, remove: (x) => ({ ...x, exclude: { ...x.exclude, equipment: without(x.exclude.equipment, v) } }) });
  for (const v of f.exclude.muscles)
    out.push({ label: `No ${muscleGroup(v).label.toLowerCase()}`, remove: (x) => ({ ...x, exclude: { ...x.exclude, muscles: without(x.exclude.muscles, v) } }) });
  for (const v of f.exclude.patterns)
    out.push({ label: `No ${movementPatternLabel(v).toLowerCase()}`, remove: (x) => ({ ...x, exclude: { ...x.exclude, patterns: without(x.exclude.patterns, v) } }) });
  return out;
}

/**
 * Search, filters and the list of exercises: the add/replace picker and Library > Exercises use the
 * same one. Gym words become suggested chips ("db chest" suggests Dumbbell and Chest) that re-rank the
 * list; tapping one makes it a strict filter. With an empty box it shows suggestions for the workout,
 * favourites and recent exercises above the full list.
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
  // Suggestions the user crossed out. A word's chip stays out while the word is typed; an
  // assistant's chip stays out until the box is cleared (its answer goes and comes back as the
  // user types, so it can't be followed the same way).
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [removedAnswers, setRemovedAnswers] = useState<ReadonlySet<string>>(new Set());
  const q = useDeferredValue(query);
  // Layer 2: the query's meaning, once the user pauses (undefined until it answers for this query).
  const meaning = useQueryMeaning(q);
  // The meaning model downloads on Wi-Fi from the first search (it waits quietly off Wi-Fi).
  const meaningModel = useModel('meaning');
  const searching = q.trim() !== '';
  useEffect(() => {
    if (searching && meaningModel.state.status === 'absent') meaningModel.startUnlessRemoved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, meaningModel.state.status]);

  const ctx = useMemo<SearchContext>(() => {
    const sessions = new Map<string, number>();
    const lastDone = new Map<string, string>();
    for (const [id, s] of stats) {
      sessions.set(id, s.sessions);
      if (s.lastAt) lastDone.set(id, s.lastAt);
    }
    return { mode, favorites, sessions, lastDone, replacing, session, now: Date.now() };
  }, [mode, favorites, stats, replacing, session]);

  // Layer 3: the assistant's chips, after a pause in typing; they join the word chips as suggestions.
  const assistantChips = useAssistantChips(useAssistant(), q);
  // Every chip the current words and the assistant would suggest, before the crossed-out ones go.
  const wordChips = useMemo(() => chipsOf(readQuery(q)), [q]);
  // A crossed-out word chip is forgotten once no typed word suggests it, so it can come back if
  // the user types its word again later.
  useEffect(() => {
    setRemoved((prev) => {
      const live = new Set(wordChips.map(chipKey));
      const kept = [...prev].filter((k) => live.has(k));
      return kept.length === prev.size ? prev : new Set(kept);
    });
  }, [wordChips]);
  useEffect(() => {
    if (q.trim() === '') setRemovedAnswers((prev) => (prev.size ? new Set() : prev));
  }, [q]);
  const crossed = useMemo(() => ({ words: removed, answers: removedAnswers }), [removed, removedAnswers]);
  const suggested = useMemo(() => shownChips(wordChips, assistantChips, filters, crossed), [wordChips, assistantChips, filters, crossed]);
  const crossOut = (c: SuggestedChip) => {
    const next = crossOutChip(c, wordChips, assistantChips, crossed);
    setRemoved(next.words);
    setRemovedAnswers(next.answers);
  };

  const typed = q.trim();
  const items = useMemo<Item[]>(() => {
    // Nothing asked for (empty, or only what to leave out, like "no barbell"): the sectioned view.
    const browsing = wantedText(typed) === '' && suggested.length === 0;
    if (!browsing) {
      const ranked = exerciseRanker.rank({ items: all, query: q, filters, ctx, suggested, meaning }).filter((e) => e.id !== replacing?.id && !e.deleted);
      return group('found', count(ranked.length), ranked);
    }
    const box = emptyBox(all, filters, ctx);
    const rest = exerciseRanker
      .rank({ items: all, query: '', filters, ctx: { ...ctx, mode: 'browse' }, suggested: [] })
      .filter((e) => e.id !== replacing?.id && !e.deleted)
      .sort((a, b) => a.name.localeCompare(b.name));
    const above = [
      ...group('suggested', mode === 'replace' ? 'Similar' : 'Suggested for this workout', box.suggested),
      ...group('favorites', 'Favourites', box.favorites),
      ...group('recent', 'Recent', box.recent),
    ];
    return [...above, ...group('all', hasFilters(filters) ? count(rest.length) : 'All exercises', rest)];
  }, [all, q, typed, filters, ctx, suggested, meaning, replacing, mode]);

  const set = <K extends keyof ExerciseFilters>(k: K, v: ExerciseFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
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
        {extras.length + suggested.length > 0 ? (
          <ChipRow bleed={bleed} accessibilityLabel="Suggested filters">
            {extras.map((x) => (
              <Chip key={`x-${x.label}`} label={x.label} glyph="close" active accessibilityLabel={`Remove filter ${x.label}`} onPress={() => setFilters(x.remove)} />
            ))}
            {suggested.map((c) => (
              <SuggestionChip
                key={chipKey(c)}
                label={chipLabel(c)}
                onApply={() => setFilters((f) => tapChip(f, c))}
                onRemove={() => crossOut(c)}
              />
            ))}
          </ChipRow>
        ) : null}
      </View>
      <PageList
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
            <Section title={typed ? `No exercise matches “${typed}”` : 'No exercise matches these filters'}>
              <NavRow glyph="plus" tone="accent" title={typed ? `Create “${typed}”` : 'New exercise'} onPress={() => !stale && onCreate(typed)} />
            </Section>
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
    <NavRow
      title={ex.name}
      detail={[exerciseLine(ex), history].filter(Boolean).join(' · ')}
      onPress={() => onPress(ex)}
      accessoryLabel={[summary?.lastMedal ? `${MEDAL_NAMES[summary.lastMedal].toLowerCase()} medal last time` : null, starred ? 'favourite' : null].filter(Boolean).join(', ')}
      accessory={
        summary?.lastMedal || starred || points.length >= 2 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
            {starred ? (
              <AgentField {...starField}>
                <Glyph name="star.filled" size={14} color={t.colors.accent} />
              </AgentField>
            ) : null}
            {/* A record in its latest session (ADR 0024). */}
            {summary?.lastMedal ? <Medal rank={summary.lastMedal} size={16} /> : null}
            {points.length >= 2 ? <Sparkline values={points} width={48} /> : null}
          </View>
        ) : null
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
