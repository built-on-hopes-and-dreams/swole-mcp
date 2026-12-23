import { Pressable, View } from 'react-native';
import { perfMetric, recordAchievements, setLabels, setName, type ResolvedUnits, type Workout } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Medal } from '../../ui/Medal';
import { Body, Label } from '../../ui/Text';
import { medalWords, perfValueText } from './present';

/** "1 PR", "3 PRs": one per set or session total that holds a medal. */
export const prCount = (w: Pick<Workout, 'records'>) => {
  const n = recordAchievements(w.records).length;
  return `${n} ${n === 1 ? 'PR' : 'PRs'}`;
};

/**
 * A finished workout's PRs (ADR 0024), one line each, gold first: medal, the exercise and which
 * set, and what it beat ("e1RM 117 kg · heaviest 105 kg"). Rows open the exercise's page when
 * `onOpen` is given. Nothing renders without records.
 */
export function RecordList({
  workout: w,
  units,
  limit,
  onOpen,
}: {
  workout: Pick<Workout, 'records' | 'exercises'>;
  units: ResolvedUnits;
  /** Show at most this many (best first) and say how many more. */
  limit?: number;
  onOpen?: (exerciseId: string) => void;
}) {
  const t = useTheme();
  const all = recordAchievements(w.records);
  if (all.length === 0) return null;
  const shown = limit ? all.slice(0, limit) : all;
  const instance = new Map(w.exercises.map((e) => [e.id, e]));
  return (
    <View style={{ gap: t.space.xs }}>
      {shown.map((a) => {
        const e = instance.get(a.exerciseInstanceId);
        const name = e?.name ?? 'Exercise';
        const i = e && a.setId ? e.sets.findIndex((s) => s.id === a.setId) : -1;
        const which = a.setId ? (e && i >= 0 ? setName(e.sets[i]!.type, setLabels(e.sets)[i]!) : 'A set') : 'Session total';
        const what = a.records
          .slice(0, 3)
          .map((r) => `${perfMetric(r.kind)?.short ?? r.kind} ${perfValueText(r.kind, r.value, units, e)}`)
          .join(' · ');
        return (
          <Pressable
            key={a.key}
            disabled={!onOpen}
            onPress={() => onOpen?.(a.exerciseId)}
            accessibilityRole={onOpen ? 'button' : 'text'}
            accessibilityLabel={`${medalWords(a.rank)}: ${name}, ${which}. ${what}`}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.space.md,
              minHeight: 48,
              borderRadius: t.radius.sm,
              backgroundColor: pressed ? t.colors.raised : 'transparent',
            })}
          >
            <Medal rank={a.rank} size={22} />
            <View style={{ flex: 1 }}>
              <Body weight="500" numberOfLines={1}>{`${name} · ${which}`}</Body>
              <Label numberOfLines={2} style={{ fontVariant: ['tabular-nums'] }}>{what}</Label>
            </View>
          </Pressable>
        );
      })}
      {limit && all.length > limit ? <Label>{`${all.length - limit} more on the workout's page`}</Label> : null}
    </View>
  );
}
