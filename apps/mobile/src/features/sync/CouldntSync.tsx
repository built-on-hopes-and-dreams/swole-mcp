import { useState } from 'react';
import { View } from 'react-native';
import { commandByName } from '@swole/shared';
import { useLocal, useRejected } from '../../data/hooks';
import type { Engine } from '../../data/engine';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';

/** How many commands wait for the server; re-renders only when the count changes. */
export function usePendingCount(engine: Engine): number {
  return useLocal(engine, ['_pending'], () => engine.status().pending, [], () => engine.status().pending);
}

/** "3 waiting to sync": its own component, so a command's round trip re-renders this line alone. */
export function WaitingToSync() {
  const pending = usePendingCount(useUserScope().engine);
  return pending > 0 ? <Label>{`${pending} waiting to sync`}</Label> : null;
}

/**
 * "Couldn't sync" (ADR 0047): each change the server refused, with what it said. Try again runs it
 * once more on the phone and queues it; Discard drops it (the phone already shows the server's data).
 */
export function CouldntSync({ style }: { style?: object }) {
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
      setLocal((m) => new Map(m).set(changeId, e instanceof Error ? e.message : String(e)));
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
      <Label>Couldn't sync</Label>
      {rejected.map((r) => (
        <View
          key={r.changeId}
          style={{ gap: t.space.xs, padding: t.space.md, borderRadius: t.radius.sm, borderWidth: t.effects.stroke, borderColor: t.colors.line, backgroundColor: t.colors.surface }}
        >
          <Body>{commandByName(r.command)?.title ?? r.command}</Body>
          <Body tone="muted">{local.get(r.changeId) ?? r.error.message}</Body>
          <View style={{ flexDirection: 'row', gap: t.space.lg }}>
            <TextButton label="Try again" disabled={busy.has(r.changeId)} onPress={() => void retry(r.changeId)} />
            <TextButton label="Discard" tone="muted" onPress={() => engine.discard(r.changeId)} />
          </View>
        </View>
      ))}
    </View>
  );
}
