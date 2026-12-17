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
  onLoad,
  onKeep,
  onDiscard,
}: {
  kind: 'changed' | 'deleted';
  what: string;
  /** Changed: take the new version, losing the unsaved changes. */
  onLoad: () => void;
  /** Keep the draft; saving it replaces the other version (or brings the record back). */
  onKeep: () => void;
  /** Deleted: throw the draft away and leave. */
  onDiscard: () => void;
}) {
  const t = useTheme();
  const text = kind === 'changed' ? `This ${what} changed elsewhere. Your changes are not saved yet.` : `This ${what} was deleted elsewhere.`;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.line }}
    >
      <Body>{text}</Body>
      <View style={{ flexDirection: 'row', gap: t.space.lg }}>
        {kind === 'changed' ? <TextButton label="Load it" onPress={onLoad} /> : <TextButton label="Throw away" tone="ink" onPress={onDiscard} />}
        <TextButton label="Keep mine" tone="muted" onPress={onKeep} />
      </View>
    </View>
  );
}
