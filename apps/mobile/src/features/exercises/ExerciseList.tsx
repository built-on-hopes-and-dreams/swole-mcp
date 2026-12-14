import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import {
  CATEGORIES,
  EQUIPMENT,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  categoryLabel,
  equipmentLabel,
  muscleGroup,
  type CategoryId,
  type EquipmentId,
  type ExerciseSummary,
  type MuscleGroupId,
} from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { FilterChip, ToggleChip } from '../../ui/FilterChip';
import { IconButton } from '../../ui/IconButton';
import { SearchField } from '../../ui/SearchField';
import { Sparkline } from '../../ui/Sparkline';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useOverlayInset } from '../../ui/overlayInset';
import { useExercises, useExerciseStats, useFavorites } from './catalog';
import type { LibraryExercise } from './library';
import { exerciseLine, historyLine } from './present';
import { NO_FILTERS, readQuery, searchExercises, type ExerciseFilters } from './search';

const MUSCLE_OPTIONS = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
const RECENT = 6;

const hasFilters = (f: ExerciseFilters) => f.favorites || f.mine || f.categories.length + f.equipment.length + f.muscles.length > 0;

type Item = { kind: 'header'; key: string; title: string } | { kind: 'row'; key: string; ex: LibraryExercise };

/**
 * Search, filters and the list of exercises: the add/replace picker and Library > Exercises use the
 * same one. Typing reads gym words as filters ("db chest" = dumbbell + chest); the line under the box
 * says how the query was read, so a surprising result explains itself.
 */
export function ExerciseList({
  onSelect,
  onInfo,
  onCreate,
  replacing,
  showStar,
  padded = true,
}: {
  onSelect: (ex: LibraryExercise) => void;
  /** Picker only: the (i) on each row opens the details. */
  onInfo?: (ex: LibraryExercise) => void;
  onCreate: (name: string) => void;
  replacing?: LibraryExercise;
  /** Library: a star on each row to favourite in place. */
  showStar?: { toggle: (ex: LibraryExercise, on: boolean) => void };
  /** False when the screen around it already pads the sides. */
  padded?: boolean;
}) {
  const t = useTheme();
  const overlay = useOverlayInset();
  const all = useExercises();
  const stats = useExerciseStats();
  const favorites = useFavorites();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ExerciseFilters>(NO_FILTERS);
  const q = useDeferredValue(query);

  const sessions = useMemo(() => new Map([...stats].map(([id, s]) => [id, s.sessions])), [stats]);
  const items = useMemo<Item[]>(() => {
    const ranked = searchExercises(all, q, filters, { favorites, sessions, replacing }).filter((e) => e.id !== replacing?.id);
    const browsing = q.trim() === '' && !hasFilters(filters);
    if (!browsing) return ranked.map((ex) => ({ kind: 'row', key: ex.id, ex }));
    if (replacing) {
      const similar = ranked.slice(0, 8);
      const rest = ranked.slice(8).sort((a, b) => a.name.localeCompare(b.name));
      return [
        { kind: 'header', key: 'h-similar', title: 'Similar' },
        ...similar.map((ex): Item => ({ kind: 'row', key: `s-${ex.id}`, ex })),
        { kind: 'header', key: 'h-all', title: 'All exercises' },
        ...rest.map((ex): Item => ({ kind: 'row', key: ex.id, ex })),
      ];
    }
    const recent = [...stats.values()]
      .filter((s) => s.lastAt)
      .sort((a, b) => b.lastAt!.localeCompare(a.lastAt!))
      .map((s) => all.find((e) => e.id === s.exerciseId))
      .filter((e): e is LibraryExercise => !!e)
      .slice(0, RECENT);
    const list: Item[] = [];
    if (recent.length) {
      list.push({ kind: 'header', key: 'h-recent', title: 'Recent' }, ...recent.map((ex): Item => ({ kind: 'row', key: `r-${ex.id}`, ex })));
      list.push({ kind: 'header', key: 'h-all', title: 'All exercises' });
    }
    for (const ex of all) list.push({ kind: 'row', key: ex.id, ex });
    return list;
  }, [all, q, filters, favorites, sessions, stats, replacing]);

  const reading = useMemo(() => {
    const r = readQuery(q);
    return [...r.equipment.map(equipmentLabel), ...r.muscles.map((m) => muscleGroup(m).label), ...r.categories.map(categoryLabel)];
  }, [q]);
  const set = <K extends keyof ExerciseFilters>(k: K, v: ExerciseFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  // Recent rows repeat ones in All: count each exercise once.
  const rows = useMemo(() => new Set(items.flatMap((i) => (i.kind === 'row' ? [i.ex.id] : []))).size, [items]);
  // The list catches up a moment after the typing: fade the old results so they never pass for the new ones.
  const stale = q !== query;
  const typed = q.trim();
  const noun = `${reading.length ? `${reading.join(' · ').toLowerCase()} ` : ''}${rows === 1 ? 'exercise' : 'exercises'}`;
  const summary = `${rows} ${noun}${typed ? ` for “${typed}”` : ''}`;

  const renderItem = useCallback(
    ({ item }: { item: Item }) =>
      item.kind === 'header' ? (
        <Label style={{ marginTop: t.space.lg, marginBottom: t.space.xs }}>{item.title}</Label>
      ) : (
        <ExerciseRow
          ex={item.ex}
          summary={stats.get(item.ex.id)}
          favorite={favorites.has(item.ex.id)}
          onPress={onSelect}
          onInfo={onInfo}
          onStar={showStar?.toggle}
        />
      ),
    [t, stats, favorites, onSelect, onInfo, showStar?.toggle],
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: padded ? t.space.lg : 0, gap: t.space.sm }}>
        <SearchField value={query} onChangeText={setQuery} placeholder="Name, muscle, equipment…" accessibilityLabel="Search exercises" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          <ToggleChip label="Favourites" glyph="star" on={filters.favorites} onChange={(v) => set('favorites', v)} />
          <ToggleChip label="Yours" on={filters.mine} onChange={(v) => set('mine', v)} />
          <FilterChip<MuscleGroupId> label="Muscle" value={filters.muscles[0] ?? null} options={MUSCLE_OPTIONS} onChange={(v) => set('muscles', v ? [v] : [])} />
          <FilterChip<EquipmentId> label="Equipment" value={filters.equipment[0] ?? null} options={EQUIPMENT_OPTIONS} onChange={(v) => set('equipment', v ? [v] : [])} />
          <FilterChip<CategoryId> label="Type" value={filters.categories[0] ?? null} options={CATEGORY_OPTIONS} onChange={(v) => set('categories', v ? [v] : [])} />
        </View>
        {/* Always in view, whatever the list shows: what the search matched, and the way to add your own. */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.space.md,
            paddingTop: t.space.sm,
            paddingBottom: t.space.md,
            borderBottomWidth: 1,
            borderBottomColor: t.colors.line,
          }}
        >
          <Label style={{ flex: 1 }} numberOfLines={2}>
            {summary}
          </Label>
          {/* Only an empty search hands its words over as the new exercise's name. */}
          <TextButton
            label={!stale && typed && rows === 0 ? `Create “${typed}”` : 'New exercise'}
            glyph="plus"
            onPress={() => onCreate(!stale && rows === 0 ? typed : '')}
          />
        </View>
      </View>
      <FlatList
        data={items}
        keyExtractor={(i) => i.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
        style={{ opacity: stale ? 0.4 : 1 }}
        contentContainerStyle={{ paddingHorizontal: padded ? t.space.lg : 0, paddingBottom: t.space.xl + overlay }}
        renderItem={renderItem}
        ListEmptyComponent={
          <View style={{ paddingVertical: t.space.xl, gap: t.space.sm }}>
            <Body tone="muted">No exercise matches {typed ? `“${typed}”` : 'these filters'}.</Body>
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
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary?.lastMedal ? `${ex.name}, ${MEDAL_NAMES[summary.lastMedal].toLowerCase()} medal last time` : ex.name}
        onPress={() => onPress(ex)}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.space.md,
          paddingVertical: t.space.md,
          paddingHorizontal: t.space.sm,
          marginHorizontal: -t.space.sm,
          borderRadius: t.radius.sm,
          backgroundColor: pressed ? t.colors.surface : 'transparent',
        })}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Body weight="700" style={{ fontSize: 17, flexShrink: 1 }} numberOfLines={1}>
              {ex.name}
            </Body>
            {favorite && !onStar ? <Glyph name="star.filled" size={12} color={t.colors.inkMuted} /> : null}
            {/* A record in its latest session (ADR 0024). */}
            {summary?.lastMedal ? <Medal rank={summary.lastMedal} size={13} /> : null}
          </View>
          <Label numberOfLines={1}>{history ? `${exerciseLine(ex)} · ${history}` : exerciseLine(ex)}</Label>
        </View>
        {points.length >= 2 ? <Sparkline values={points} /> : null}
      </Pressable>
      {onStar ? (
        <IconButton glyph={favorite ? 'star.filled' : 'star'} size={18} accessibilityLabel={favorite ? `Unfavourite ${ex.name}` : `Favourite ${ex.name}`} onPress={() => onStar(ex, !favorite)} />
      ) : null}
      {onInfo ? <IconButton glyph="info" size={18} accessibilityLabel={`About ${ex.name}`} onPress={() => onInfo(ex)} /> : null}
    </View>
  );
});
