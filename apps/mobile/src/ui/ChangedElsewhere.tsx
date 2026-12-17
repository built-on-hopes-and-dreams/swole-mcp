import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body } from './Text';
import { TextButton } from './TextButton';

/**
 * The line an editor shows when what it edits changed or was deleted elsewhere while it was open
 * (ADR 0030): an agent, another phone. `what` names the record ("template", "routine").
 */
export function ChangedElsewhere({
  kind,
  what,
  by,
  onLoad,
  onKeep,
  onDiscard,
}: {
  kind: 'changed' | 'deleted';
  what: string;
  /** The agent that changed it, when an agent did (SyncRecord.by). */
  by: string | null;
  /** Changed: take the new version, losing the unsaved changes. */
  onLoad: () => void;
  /** Keep the draft; saving it replaces the other version (or brings the record back). */
  onKeep: () => void;
  /** Deleted: throw the draft away and leave. */
  onDiscard: () => void;
}) {
  const t = useTheme();
  const who = by ? `${by} ${kind === 'changed' ? 'changed' : 'deleted'} this ${what}` : `This ${what} ${kind === 'changed' ? 'changed' : 'was deleted'} elsewhere`;
  const text = kind === 'changed' ? `${who}. Your changes are not saved yet.` : `${who}.`;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: t.effects.stroke, borderColor: t.colors.edge }}
    >
      <Body>{text}</Body>
      <View style={{ flexDirection: 'row', gap: t.space.lg }}>
        {kind === 'changed' ? <TextButton label="Load it" onPress={onLoad} /> : <TextButton label="Throw away" tone="ink" onPress={onDiscard} />}
        <TextButton label="Keep mine" tone="muted" onPress={onKeep} />
      </View>
    </View>
  );
}
