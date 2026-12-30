import { useLocalSearchParams } from 'expo-router';
import { useChanges } from '../../../../../features/swolegpt/data';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { Card } from '../../../../../ui/Card';
import { PageList } from '../../../../../ui/PageList';
import { PageNote } from '../../../../../ui/PageNote';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { Body, Label } from '../../../../../ui/Text';
import { TextButton } from '../../../../../ui/TextButton';
import { whyNotSaved } from '../../../../../ui/notice/notSaved';

/** Each place a rule of the import was used: where, what it was, and what it becomes. */
export default function ChangesPage() {
  const t = useTheme();
  const { rule, title, list } = useLocalSearchParams<{ rule: string; title: string; list: string }>();
  const q = useChanges(rule);
  const all = q.data?.pages.flatMap((p) => p.changes) ?? [];
  return (
    <Screen title={list} scroll={false}>
      <PageNote>{title}</PageNote>
      {q.error ? <PageNote>{whyNotSaved(q.error)}</PageNote> : null}
      {q.error && !q.isFetching ? <TextButton label="Try again" onPress={() => void (all.length ? q.fetchNextPage() : q.refetch())} /> : null}
      <PageList
        data={all}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ gap: t.space.sm }}
        onEndReached={() => {
          if (q.hasNextPage && !q.isFetching && !q.error) void q.fetchNextPage();
        }}
        ListFooterComponent={q.isFetching ? <Skeleton width="100%" height={t.size.skeleton.row} /> : undefined}
        renderItem={({ item: c }) => (
          <Card>
            <Body weight="700">{c.what}</Body>
            {c.where ? <Label>{c.where}</Label> : null}
            {c.was ? <Body tone={c.now === null ? 'ink' : 'muted'}>{c.now === null ? c.was : `Was: ${c.was}`}</Body> : null}
            {c.now === null ? null : <Body>{`Now: ${c.now}`}</Body>}
          </Card>
        )}
      />
    </Screen>
  );
}
