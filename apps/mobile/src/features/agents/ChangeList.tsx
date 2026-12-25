import { View } from 'react-native';
import type { ChangeSummary } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { NavList } from '../../ui/NavRow';
import { GroupRow } from '../../ui/FormGroup';
import { Body, Label } from '../../ui/Text';
import { Ago } from '../../ui/Ago';
import { changeLine } from './present';

/** An agent's recent changes, newest first, each with Undo while it can still be undone. */
export function ChangeList({
  changes,
  onUndo,
  undoing,
}: {
  changes: readonly ChangeSummary[];
  onUndo: (id: string) => void;
  /** The change being undone right now, if any. */
  undoing: string | null;
}) {
  const t = useTheme();
  if (changes.length === 0) return <Body tone="muted">No changes yet</Body>;
  return (
    <NavList>
      {changes.map((c) => {
        const l = changeLine(c);
        return (
          <GroupRow key={c.id}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.md }}>
              <Body weight="500" style={{ flex: 1 }}>{l.title}</Body>
              <Label>
                <Ago at={c.at} />
              </Label>
            </View>
            {l.documents.map((d, i) => (
              <Body key={i} tone={l.undone ? 'muted' : 'ink'} style={l.undone ? { textDecorationLine: 'line-through' } : undefined}>
                {d}
              </Body>
            ))}
            {l.undone ? (
              <Label>
                Undone <Ago at={c.undoneAt} />
              </Label>
            ) : null}
            {l.canUndo ? (
              <GhostButton
                label={undoing === c.id ? 'Undoing…' : 'Undo'}
                disabled={undoing !== null}
                onPress={() => onUndo(c.id)}
                accessibilityLabel={`Undo: ${l.title}`}
                style={{ alignSelf: 'flex-start' }}
              />
            ) : null}
          </GroupRow>
        );
      })}
    </NavList>
  );
}
