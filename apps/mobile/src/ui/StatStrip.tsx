import { Fragment, useCallback, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { fitRow } from './fitRow';
import { Figure, Label, type Tone } from './Text';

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
 * 0033). A screen reader hears the cell as one item:
 * label, value, then the lead mark ("PRs, 3, best gold medal").
 */
export function StatCell({ stat: s, size, style, heard = true }: { stat: Stat; /** False inside something that already says it. */ heard?: boolean; /** The value's size, already fitted to the row it stands in (StatStrip); else the value fits itself to its own cell. */ size?: number; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <View accessible={heard} accessibilityLabel={heard ? [s.label, s.value, s.lead?.label].filter(Boolean).join(', ') : undefined} style={[{ flex: 1, gap: t.space.xs }, style]}>
      <StatLabel stat={s} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.xs }}>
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

/**
 * Stats at one size, grouped by space only: a row of them, or a grid of `columns` equal ones (a card's figures, two and two). Large text takes
 * fewer to a row, so a name is never cut. `size`: the values', where something above them is the point. With `onPick` each stands on a line and
 * is a choice, the picked one's (`picked`, its label) line and value lit: which of them the chart under them draws. With `onOpen` a tap says more about one.
 */
export function StatStrip({ stats, size, columns: most, picked, onPick, onOpen }: { stats: readonly Stat[]; size?: number; columns?: number; picked?: string; onPick?: (label: string) => void; onOpen?: { press: (label: string) => void; hint: string } }) {
  const t = useTheme();
  const full = size ?? t.type.stat;
  const row = useRef<ComponentRef<typeof View>>(null);
  const labels = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const values = useRef<(ComponentRef<typeof View> | null)[]>([]);
  const [fit, setFit] = useState<ReturnType<typeof fitRow> | null>(null);
  const said = JSON.stringify(stats.map((s) => [s.label, s.icon, s.value, s.lead?.label]));
  const gap = t.space.md;
  const measure = useCallback(() => {
    // The new architecture answers at once, so the row is right in its first frame.
    row.current?.measure((_x, _y, width) => {
      if (!width) return;
      const wide = (v: ComponentRef<typeof View>) => {
        let w = 0;
        v.measure((_vx, _vy, own) => void (w = Math.ceil(own * BOLDER)));
        return w;
      };
      const cells = labels.current.flatMap((l, i) => (l && values.current[i] ? [{ label: wide(l), value: wide(values.current[i]) }] : []));
      const next = fitRow(cells, width, gap, most, !!most);
      setFit((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    });
  }, [gap, most]);
  useLayoutEffect(measure, [measure, said, full]);
  const columns = fit?.columns ?? most ?? stats.length;
  const rows = Array.from({ length: Math.ceil(stats.length / Math.max(1, columns)) }, (_, i) => stats.slice(i * columns, (i + 1) * columns));
  return (
    <View ref={row} onLayout={measure} accessibilityRole={onPick ? 'radiogroup' : undefined}>
      {/* Every label and value as wide as it wants to be, never seen: what the row has to hold. */}
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position: 'absolute', width: UNBOUND, flexDirection: 'row', opacity: 0 }}>
        {stats.map((s, i) => (
          <Fragment key={s.label}>
            <View collapsable={false} ref={(v) => void (labels.current[i] = v)}>
              <StatLabel stat={s} />
            </View>
            <View collapsable={false} ref={(v) => void (values.current[i] = v)} style={{ flexDirection: 'row', gap: t.space.xs }}>
              {s.lead?.mark}
              <Figure size={full} numberOfLines={1}>{s.value}</Figure>
            </View>
          </Fragment>
        ))}
      </View>
      {rows.map((cells, r) => (
        <View key={r} style={{ flexDirection: 'row', gap, marginTop: r && onPick ? t.space.sm : 0 }}>
          {cells.map((s, i) => {
            const on = s.label === picked;
            const place = { minWidth: most ? 0 : fit?.needs[r * columns + i], paddingVertical: t.space.sm };
            const pressed = onPick || onOpen;
            const cell = <StatCell stat={on ? { ...s, tone: 'accent' } : s} size={Math.floor(full * (fit?.scale ?? 1))} style={pressed ? undefined : place} heard={!pressed} />;
            const says = { accessibilityLabel: `${s.label}, ${s.value}`, children: cell };
            return onPick ? (
              <Pressable key={s.label} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onPick(s.label)} style={{ flex: 1, ...place, borderBottomWidth: t.effects.stroke, borderBottomColor: on ? t.colors.accent : t.colors.line }} {...says} />
            ) : onOpen ? (
              <Pressable key={s.label} accessibilityRole="button" accessibilityHint={onOpen.hint} onPress={() => onOpen.press(s.label)} style={{ flex: 1, ...place }} {...says} />
            ) : (
              <Fragment key={s.label}>{cell}</Fragment>
            );
          })}
          {/* A last row that isn't full keeps the columns' width. */}
          {most ? Array.from({ length: columns - cells.length }, (_, i) => <View key={`none ${i}`} style={{ flex: 1 }} />) : null}
        </View>
      ))}
    </View>
  );
}

/** Wider than any row's labels and values together, so measuring never wraps or cuts one. */
const UNBOUND = 4000;
/** Android draws text a little wider than it measures it when the phone's bold text is on. */
const BOLDER = 1.05;

/** A stat's name, its glyph before it. */
function StatLabel({ stat: s }: { stat: Stat }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      {s.icon ? <Glyph name={s.icon} size={t.type.kickerGlyph} color={t.colors.inkMuted} /> : null}
      <Label numberOfLines={1} style={{ flexShrink: 1 }}>
        {s.label}
      </Label>
    </View>
  );
}
