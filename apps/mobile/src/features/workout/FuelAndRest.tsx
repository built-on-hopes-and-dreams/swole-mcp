/**
 * "Fuel and rest" (lifestyle D-10, S-6, 2.9): beside a workout, the night before (total sleep,
 * efficiency, HRV against the user's normal), the food in the 4 h before the start and, once it has
 * ended, the 2 h after (energy, protein, carbohydrate), and the body weight it uses. Every figure is
 * get_workout_fuel's (FuelStrip reads it live). Hide numbers (X-6) hides energy and body weight.
 */
import { memo } from 'react';
import { View } from 'react-native';
import type { CommandOutput, ResolvedUnits } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { StatCell } from '../../ui/StatStrip';
import { Label } from '../../ui/Text';
import { weightText } from '../body/format';
import { atLeast, energyText, type DietUnits } from '../diet/format';
import { durationText } from '../sleep/format';
import { BlockHead } from './RecapParts';

export type Fuel = CommandOutput<'get_workout_fuel'>;
type Window = Fuel['before'];

const VS_NORMAL = { lower: 'below your normal', within: 'within your normal', higher: 'above your normal' } as const;
const grams = (g: number) => `${Math.round(g)} g`;

/** A food window in one line: "at least 1,200 kcal · 30 g protein · 140 g carbs", or that nothing was logged. */
export function windowText(w: Window, units: DietUnits, hide: boolean): string {
  if (!w.entries) return 'Nothing logged';
  return [atLeast(energyText(w.energyJ, units.energy, hide), hide ? 0 : w.missing.energyJ), `${atLeast(grams(w.proteinG), w.missing.proteinG)} protein`, `${atLeast(grams(w.carbohydrateG), w.missing.carbohydrateG)} carbs`].join(' · ');
}

/** The night in one line: "7 h 10 min · 91% · HRV 62 ms, within your normal". */
export function nightText(n: Fuel['night']): string {
  if (!n) return 'No sleep recorded';
  return [
    n.totalSleepS != null ? durationText(n.totalSleepS) : null,
    n.efficiency != null ? `${Math.round(n.efficiency * 100)}% efficiency` : null,
    n.hrvMs != null ? `HRV ${Math.round(n.hrvMs)} ms${n.hrvVsNormal ? `, ${VS_NORMAL[n.hrvVsNormal]}` : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The strip from get_workout_fuel's answer (pure props, so render tests draw it from a real engine). */
export const FuelAndRest = memo(function FuelAndRest({ fuel, units, diet, hide, running }: { fuel: Fuel; units: ResolvedUnits; diet: DietUnits; hide: boolean; running: boolean }) {
  const t = useTheme();
  const row = (label: string, text: string) => (
    <View accessible accessibilityLabel={`${label}: ${text}`} style={{ gap: t.space.xs / 2 }}>
      <Label>{label}</Label>
      <Label tone="ink">{text}</Label>
    </View>
  );
  return (
    <View style={{ gap: t.space.sm }}>
      <BlockHead glyph="timer" text="Fuel and rest" />
      <View style={{ flexDirection: 'row', gap: t.space.md }}>
        <StatCell stat={{ label: 'Slept', value: fuel.night?.totalSleepS != null ? durationText(fuel.night.totalSleepS) : '—' }} />
        <StatCell stat={{ label: 'Body weight', value: fuel.bodyMassKg != null ? weightText(units, fuel.bodyMassKg, hide) : '—' }} />
      </View>
      {row('The night before', nightText(fuel.night))}
      {row('4 h before the start', windowText(fuel.before, diet, hide))}
      {fuel.after ? row('2 h after the end', windowText(fuel.after, diet, hide)) : running ? row('After', 'Shows the 2 h after you finish') : null}
    </View>
  );
});

