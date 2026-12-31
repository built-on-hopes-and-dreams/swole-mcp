import type { ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { perfMetric, setName, type PerfRank, type ResolvedUnits, type SetTypeId, type WorkoutExercise } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Medal } from '../../ui/Medal';
import { GhostButton } from '../../ui/Button';
import { Body, Label } from '../../ui/Text';
import { SheetTitle } from '../../ui/SheetTitle';
import { perfValueText, rankWords } from './present';

/** A metric's name over where it placed. */
const ROW_H = 40;

/**
 * One completed set, metric by metric: its value and where it placed against every earlier set of
 * the exercise ("Best ever", "2nd best", "Ties your best"), with a medal on the ones that earned one.
 */
export function SetPerformance({ ranks, exercise, units, none = 'This set has no numbers to compare yet.', room = 0 }: { ranks: readonly PerfRank[]; exercise: Pick<WorkoutExercise, 'display'>; units: ResolvedUnits; /** Said when it has no ranks. */ none?: string; /** Rows to keep room for, ranked or not. */ room?: number }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const minHeight = room ? room * ROW_H * fontScale + (room - 1) * t.space.sm : undefined;
  if (ranks.length === 0)
    return (
      <View style={{ minHeight }}>
        <Body tone="muted">{none}</Body>
      </View>
    );
  return (
    <View style={{ gap: t.space.sm, minHeight }}>
      {ranks.map((r) => {
        const d = perfMetric(r.metric)!;
        return (
          <View
            key={`${r.metric}|${r.group}`}
            accessible
            accessibilityLabel={`${d.label}: ${perfValueText(r.metric, r.value, units, exercise)}. ${rankWords(r)}${r.medal ? '. Medal' : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: ROW_H }}
          >
            <View style={{ width: 20, alignItems: 'center' }}>{r.medal ? <Medal rank={r.medal} size={18} /> : null}</View>
            <View style={{ flex: 1 }}>
              <Body numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: t.type.body }}>{d.label}</Body>
              <Label numberOfLines={1} tone={r.medal ? 'ink' : 'muted'}>{rankWords(r)}</Label>
            </View>
            <Body weight="700" style={{ fontVariant: ['tabular-nums'] }}>
              {perfValueText(r.metric, r.value, units, exercise)}
            </Body>
          </View>
        );
      })}
    </View>
  );
}

/** A finished workout's set, read-only: its performance alone. Rendered by DialogHost, so data comes as props. */
export function SetPerformanceSheet({
  exercise: e,
  type,
  label,
  ranks,
  units,
  close,
  media,
  onShare,
}: {
  exercise: Pick<WorkoutExercise, 'name' | 'display'>;
  type: SetTypeId;
  label: string;
  ranks: readonly PerfRank[];
  units: ResolvedUnits;
  close: (after?: () => void) => void;
  /** Your own finished set: its photos and videos (ADR 0088). */
  media?: ReactNode;
  /** Your own finished set: share it with friends (ADR 0029). */
  onShare?: () => void;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker={e.name} glyph="trophy" title={setName(type, label)} />
      {ranks.length ? <SetPerformance ranks={ranks} exercise={e} units={units} /> : null}
      {media}
      {onShare ? <GhostButton label="Share this set" glyph="share" onPress={onShare} /> : null}
      <GhostButton label="Done" tone="accent" solid onPress={() => close()} style={{ marginTop: t.space.sm }} />
    </View>
  );
}
