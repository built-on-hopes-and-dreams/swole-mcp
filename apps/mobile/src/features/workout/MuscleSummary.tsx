import { View } from 'react-native';
import { muscleSlugLabel, muscleStimulus, type Workout } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { catalogFacts } from '../exercises/catalog';

/**
 * Where the work went, by muscle. Stand-in for the 3D body (docs/features/body-3d.md): same
 * numbers (`muscleStimulus`), drawn as bars until the 3D view lands in this slot.
 */
export function MuscleSummary({ workout, bodyMassKg, limit = 6 }: { workout: Pick<Workout, 'exercises'>; bodyMassKg: number | null; limit?: number }) {
  const t = useTheme();
  const stim = muscleStimulus(workout, { facts: catalogFacts, bodyMassKg });
  const top = Object.entries(stim).sort((a, b) => b[1] - a[1]).slice(0, limit);
  const max = top[0]?.[1] ?? 0;
  return (
    <View style={{ borderWidth: 1, borderColor: t.colors.line, borderRadius: t.radius.sm, padding: t.space.md, gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Label>Muscles worked</Label>
        <Label>3D body soon</Label>
      </View>
      {/* Always `limit` rows so the box never changes height mid-workout (taps below stay put). */}
      {Array.from({ length: limit }, (_, i) => {
        const row = top[i];
        const pct = row && max > 0 ? row[1] / max : 0;
        return (
          <View key={i} style={{ gap: 4 }}>
            <Body style={{ fontSize: 14 }} tone={row ? 'ink' : 'muted'} numberOfLines={1}>
              {row ? muscleSlugLabel(row[0]) : i === 0 ? 'Finish a set and the muscles it hit show here' : ' '}
            </Body>
            <View style={{ height: 6, backgroundColor: t.colors.skeleton }}>
              {row ? <View style={{ height: 6, width: `${Math.max(4, pct * 100)}%`, backgroundColor: t.colors.accent, opacity: 0.35 + 0.65 * pct }} /> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
