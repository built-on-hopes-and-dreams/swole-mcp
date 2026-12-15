import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { perfMetric, recordsBoard, viewerCopy, type RecordBest } from '@swole/shared';
import { useLocal } from '../../../../data/db';
import { STATS_TABLES, workoutsWith } from '../../../../features/exercises/stats';
import { perfValueText } from '../../../../features/performance/present';
import { useProfile } from '../../../../features/profile/data';
import { useCompare } from '../../../../features/social/data';
import { nameOf } from '../../../../features/social/present';
import { UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';

/**
 * Your PRs beside a friend's on one exercise (S10). Theirs come from what they let you see; yours
 * from this phone, through the same board function, so both sides count records the same way.
 */
export default function Compare() {
  const t = useTheme();
  const { username, exerciseId } = useLocalSearchParams<{ username: string; exerciseId: string }>();
  const { units } = useProfile();
  const { db, library } = useUserScope();
  const q = useCompare(username, exerciseId);
  const mine = useLocal(
    db,
    STATS_TABLES,
    () => {
      const copies = workoutsWith(db, exerciseId).map((w) =>
        viewerCopy(w, { includeNote: false, hideWeights: false, showBody: true, showRecords: true, bodyFraction: (id) => library.get(id)?.bodyFraction ?? 0 }),
      );
      return recordsBoard(copies).filter((r) => r.exerciseId === exerciseId);
    },
    [exerciseId, library],
  );
  const d = q.data;
  const name = library.get(exerciseId)?.name ?? d?.records[0]?.exerciseName ?? 'Exercise';
  const kinds = [...new Set([...(d?.records ?? []), ...mine].map((r) => r.kind))];
  const best = (list: readonly RecordBest[], kind: string) => list.find((r) => r.kind === kind);

  return (
    <Screen>
      <PageHeader eyebrow="Compare" title={name} sub={d ? `You and ${nameOf(d.friend)}` : undefined} />
      {d === undefined ? (
        q.isError ? <Body tone="danger">Couldn't load their PRs. {q.error.message}</Body> : <UserRowsSkeleton />
      ) : kinds.length === 0 ? (
        <Body tone="muted">Neither of you has a PR on this exercise yet.</Body>
      ) : (
        <View style={{ gap: t.space.lg }}>
          <View>
            <View style={{ flexDirection: 'row', paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line }}>
              <Label style={{ flex: 2 }}>PR</Label>
              <Label style={{ flex: 2 }}>You</Label>
              <Label style={{ flex: 2 }}>{nameOf(d.friend)}</Label>
            </View>
            {kinds.map((k) => {
              const a = best(mine, k);
              const b = best(d.records, k);
              return (
                <View key={k} style={{ flexDirection: 'row', paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line }}>
                  <Body style={{ flex: 2 }}>{perfMetric(k)?.short ?? k}</Body>
                  <Body style={{ flex: 2 }} weight="700">
                    {a ? perfValueText(k, a.value, units) : '—'}
                  </Body>
                  <Body style={{ flex: 2 }} weight="700">
                    {b ? perfValueText(k, b.value, units) : '—'}
                  </Body>
                </View>
              );
            })}
          </View>
          {d.events.length ? (
            <View style={{ gap: t.space.xs }}>
              <Label>Their PRs over time</Label>
              {[...d.events]
                .sort((x, y) => y.at.localeCompare(x.at))
                .slice(0, 12)
                .map((e, i) => (
                  <Body key={i}>
                    {new Date(e.at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })} · {perfMetric(e.kind)?.short ?? e.kind} {perfValueText(e.kind, e.value, units)}
                  </Body>
                ))}
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
