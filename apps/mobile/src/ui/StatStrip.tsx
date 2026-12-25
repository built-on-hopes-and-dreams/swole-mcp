import { useCallback, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { fitRow } from './fitRow';
import { Figure, Label, figureLineHeight, type Tone } from './Text';

export interface Stat {
  label: string;
  value: string;
  tone?: Tone;
  /** A glyph before the label, so a row of stats scans by shape. */
  icon?: GlyphSlot;
  /** A small mark before the value, such as a medal, and what it says to a screen reader. */
  lead?: { mark: ReactNode; label: string };
}

/**
 * One stat: its label small and quiet, its value in the display face at `type.stat` (ADR 0032,
 * 0033). The value's line has a fixed height and the value sits at its foot, so values in a row
 * share one bottom line. A screen reader hears the cell as one item:
 * label, value, then the lead mark ("PRs, 3, best gold medal").
 */
export function StatCell({ stat: s, size, style }: { stat: Stat; /** The value's size, already fitted to the row it stands in (StatStrip); else the value fits itself to its own cell. */ size?: number; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={[s.label, s.value, s.lead?.label].filter(Boolean).join(', ')} style={[{ flex: 1, gap: t.space.xs }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        {s.icon ? <Glyph name={s.icon} size={t.type.kickerGlyph} color={t.colors.inkMuted} /> : null}
        <Label numberOfLines={1} style={{ flexShrink: 1 }}>
          {s.label}
        </Label>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.xs, height: figureLineHeight(t, t.type.stat) }}>
        {s.lead ? (
          // Centred on the value's line; hidden from screen readers, which hear the cell's label.
          <View style={{ alignSelf: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {s.lead.mark}
          </View>
        ) : null}
        <Figure size={size ?? t.type.stat} tone={s.tone ?? 'ink'} style={size ? null : { flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit={!size} minimumFontScale={0.75}>
          {s.value}
        </Figure>
      </View>
    </View>
  );
}

/** A row of stats at one size, grouped by space only: dashboard numbers, workout totals. */
export function StatStrip({ stats }: { stats: readonly Stat[] }) {
  const t = useTheme();
  const row = useRef<ComponentRef<typeof View>>(null);
  const values = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const [fit, setFit] = useState<ReturnType<typeof fitRow> | null>(null);
  const said = stats.map((s) => s.value).join('\n');
  const gap = t.space.md;
  const size = t.type.stat;
  const measure = useCallback(() => {
    // The new architecture answers at once, so the row is right in its first frame.
    row.current?.measure((_x, _y, width) => {
      if (!width) return;
      const needs: number[] = [];
      for (const v of values.current) v?.measure((_vx, _vy, w) => needs.push(Math.ceil(w)));
      const next = fitRow(needs, width, gap);
      setFit((was) => (was && was.scale === next.scale && was.needs.length === next.needs.length && was.needs.every((n, i) => n === next.needs[i]) ? was : next));
    });
  }, [gap]);
  useLayoutEffect(measure, [measure, said, size]);
  return (
    <View ref={row} onLayout={measure} style={{ flexDirection: 'row', gap }}>
      {/* Every value as wide as it wants to be, never seen: what the row has to hold. */}
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', width: UNBOUND, flexDirection: 'row', opacity: 0 }}>
        {stats.map((s, i) => (
          <View key={s.label} collapsable={false} ref={(v) => void (values.current[i] = v)} style={{ flexDirection: 'row', gap: t.space.xs }}>
            {s.lead?.mark}
            <Figure size={size} numberOfLines={1}>{s.value}</Figure>
          </View>
        ))}
      </View>
      {stats.map((s, i) => (
        <StatCell key={s.label} stat={s} size={size * (fit?.scale ?? 1)} style={{ minWidth: fit?.needs[i], paddingVertical: t.space.sm }} />
      ))}
    </View>
  );
}

/** Wider than any row's values together, so measuring never wraps or cuts one. */
const UNBOUND = 4000;
