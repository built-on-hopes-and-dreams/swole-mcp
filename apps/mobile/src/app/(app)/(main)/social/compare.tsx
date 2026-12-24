import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { View, useWindowDimensions } from 'react-native';
import { perfMetric, recordEvents, recordsBoard, viewerCopy, type RecordBest, type RecordEvent } from '@swole/shared';
import { LIBRARY_TABLES } from '../../../../features/exercises/library';
import { useFinishedLocal } from '../../../../features/workout/history';
import { workoutsWith } from '../../../../features/workout/read';
import { perfValueText } from '../../../../features/performance/present';
import { useProfile } from '../../../../features/profile/data';
import { useCompare } from '../../../../features/social/data';
import { nameOf } from '../../../../features/social/present';
import { UserRowsSkeleton } from '../../../../features/social/UserRow';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { PageHeader } from '../../../../ui/PageHeader';
import { SocialScreen } from '../../../../features/social/SocialScreen';
import { Body, Label } from '../../../../ui/Text';
import { ChipChoice } from '../../../../ui/ChipSelect';
import { LineChart } from '../../../../ui/LineChart';

/**
 * Your PRs beside a friend's on one exercise (S10). Theirs come from what they let you see; yours
 * from this phone, through the same board function, so both sides count records the same way.
 */
export default function Compare() {
  const t = useTheme();
  const { username, exerciseId } = useLocalSearchParams<{ username: string; exerciseId: string }>();
  const { units } = useProfile();
  const { engine, library } = useUserScope();
  const q = useCompare(username, exerciseId);
  const mine = useFinishedLocal(
    () => {
      const copies = workoutsWith(engine, exerciseId).map((w) =>
        viewerCopy(w, { includeNote: false, hideWeights: false, showBody: true, showRecords: true, bodyFraction: (id) => library.get(id)?.bodyFraction ?? 0, counted: library.counted() }),
      );
      return { board: recordsBoard(copies).filter((r) => r.exerciseId === exerciseId), events: recordEvents(copies, exerciseId) };
    },
    [exerciseId, library],
    LIBRARY_TABLES,
  );
  const d = q.data;
  const name = library.get(exerciseId)?.name ?? d?.records[0]?.exerciseName ?? 'Exercise';
  const kinds = [...new Set([...(d?.records ?? []), ...mine.board].map((r) => r.kind))];
  // The chart shows one PR at a time, picked from those either of you has that draw a line.
  const charted = kinds.filter((k) => perfMetric(k)?.chart);
  const [picked, setPicked] = useState<string | null>(null);
  const kind = picked && charted.includes(picked) ? picked : (charted[0] ?? null);
  const best = (list: readonly RecordBest[], kind: string) => list.find((r) => r.kind === kind);

  return (
    <SocialScreen>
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
              const a = best(mine.board, k);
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
          {kind ? (
            <View style={{ gap: t.space.md }}>
              {charted.length > 1 ? (
                <ChipChoice label="Chart" options={charted.map((k) => ({ value: k, label: perfMetric(k)?.short ?? k }))} value={kind} onChange={setPicked} />
              ) : null}
              <PrChart title="You" events={mine.events} kind={kind} />
              <PrChart title={nameOf(d.friend)} events={d.events} kind={kind} />
            </View>
          ) : null}
        </View>
      )}
    </SocialScreen>
  );
}

/** One person's PRs of one kind over time, as the exercise screen draws them (ADR 0024 charts). */
function PrChart({ title, events, kind }: { title: string; events: readonly RecordEvent[]; kind: string }) {
  const t = useTheme();
  const { units } = useProfile();
  const { width } = useWindowDimensions();
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const def = perfMetric(kind);
  const points = events
    .filter((e) => e.kind === kind)
    .map((e, i) => {
      const day = new Date(e.at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
      return { key: `${i}`, value: e.value, label: `${day}, ${perfValueText(kind, e.value, units)}`, day };
    });
  const shown = points.find((p) => p.key === selected) ?? points[points.length - 1];
  return (
    <View style={{ gap: t.space.xs }}>
      <Label>
        {title}
        {shown ? ` · ${shown.label}` : ''}
      </Label>
      {points.length ? (
        <LineChart
          points={points}
          width={width - 2 * t.space.lg}
          selected={shown?.key}
          onSelect={setSelected}
          format={(v) => perfValueText(kind, v, units)}
          invert={def?.better === 'lower'}
        />
      ) : (
        <Body tone="muted">No {def?.short ?? 'PR'} yet.</Body>
      )}
    </View>
  );
}
