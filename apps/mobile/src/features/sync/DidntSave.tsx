import { useState } from 'react';
import { View } from 'react-native';
import { commandByName } from '@swole/shared';
import { useRejected } from '../../data/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { refusalText } from './refusals';
import { cardLook } from '../../ui/energy';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { whyFailed } from '../../ui/notice/notSaved';

/**
 * "Didn't save" (ADR 0047): each change the server refused, with what it said. Try again runs it
 * once more on the phone and queues it; Discard drops it (the phone already shows the server's data).
 */
export function DidntSave({ style }: { style?: object }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const rejected = useRejected(engine);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  // A retry the phone itself refuses (the thing is gone now): its reason, in place of the server's.
  const [local, setLocal] = useState<ReadonlyMap<string, string>>(new Map());
  if (!rejected.length) return null;
  const retry = async (changeId: string) => {
    setBusy((b) => new Set(b).add(changeId));
    try {
      await engine.retry(changeId);
    } catch (e) {
      setLocal((m) => new Map(m).set(changeId, whyFailed(e)));
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(changeId);
        return n;
      });
    }
  };
  return (
    <View style={[{ gap: t.space.sm }, style]}>
      <Label>Didn't save</Label>
      {rejected.map((r) => (
        <View
          key={r.changeId}
          style={{ gap: t.space.xs, padding: t.space.md, ...cardLook(t) }}
        >
          <Body>{commandByName(r.command)?.title ?? r.command}</Body>
          <Body tone="muted">{local.get(r.changeId) ?? refusalText(r.error)}</Body>
          <View style={{ flexDirection: 'row', gap: t.space.lg }}>
            <TextButton label="Try again" disabled={busy.has(r.changeId)} onPress={() => void retry(r.changeId)} />
            <TextButton label="Discard" tone="muted" onPress={() => engine.discard(r.changeId)} />
          </View>
        </View>
      ))}
    </View>
  );
}
