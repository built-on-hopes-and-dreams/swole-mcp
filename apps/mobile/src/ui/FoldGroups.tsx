import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Collapsible } from './Collapsible';
import { FormGroup, RowLine } from './FormGroup';
import { rowHeight } from './nest';
import { Body, Label } from './Text';

export interface Fold {
  id: string;
  title: string;
  /** What matters in it, on its line while it is closed. */
  summary?: string;
  /** The same for a screen reader, where the line shortens words. */
  says?: string;
  /** What it holds. Told whether it is open: a field in a closed one must be out of the keypad's reach. */
  render: (open: boolean) => ReactNode;
}

/**
 * Parts of one long thing, a line each, that open in place: opening one closes the other, so the names stay in view and
 * the page stays short. All start closed, or `first` open. `demand`: one that must be seen now (it holds an error); it opens, and again when it is `asked` for once more.
 */
export function FoldGroups({ folds, first = null, demand = null, asked = 0 }: { folds: readonly Fold[]; first?: string | null; demand?: string | null; asked?: number }) {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(first);
  const [met, setMet] = useState<{ demand: string | null; asked: number }>({ demand: null, asked: 0 });
  if (demand !== met.demand || asked !== met.asked) {
    setMet({ demand, asked });
    if (demand) setOpen(demand);
  }
  return (
    <FormGroup>
      {folds.map((f) => {
        const on = f.id === open;
        return (
          <View key={f.id}>
            <Pressable
              onPress={() => setOpen(on ? null : f.id)}
              accessibilityRole="button"
              accessibilityState={{ expanded: on }}
              accessibilityLabel={[f.title, f.says ?? f.summary].filter(Boolean).join(', ')}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: rowHeight(t), paddingVertical: t.space.xs, paddingHorizontal: t.space.md, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
            >
              <RowLine />
              <Body weight="500">{f.title}</Body>
              <Label numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>{on ? '' : f.summary}</Label>
              <View style={{ transform: [{ rotate: on ? '180deg' : '0deg' }] }}>
                <Glyph name="chevron.down" size={16} color={on ? t.colors.accent : t.colors.inkMuted} />
              </View>
            </Pressable>
            <Collapsible open={on} resize="instant">{f.render(on)}</Collapsible>
          </View>
        );
      })}
    </FormGroup>
  );
}
