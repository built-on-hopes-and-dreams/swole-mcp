import { useState } from 'react';
import { View } from 'react-native';
import { commandByName } from '@swole/shared';
import { useLocal, useRejected } from '../../data/hooks';
import type { Engine } from '../../data/engine';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { refusalText } from './refusals';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';

/** How many commands wait for the server; re-renders only when the count changes. */
export function usePendingCount(engine: Engine): number {
  return useLocal(engine, ['_pending'], () => engine.status().pending, [], () => engine.status().pending);
}

/**
 * What stops the sync that the user can't fix by connecting: the server speaks a newer protocol (the
 * queue is kept until the app is updated, build spec §5.2), or its last call got no answer in time
 * (the phone reached out, the server didn't answer; the sync tries again). Hears only the sync's state.
 */
function useSyncBlocked(engine: Engine): 'upgrade' | 'timeout' | null {
  const read = () => {
    const s = engine.status();
    return s.upgradeRequired ? 'upgrade' : s.timedOut ? 'timeout' : null;
  };
  return useLocal(engine, ['_status'], read, [], () => String(read()));
}

/**
 * "3 waiting to sync", "Update Swole to keep syncing" when the server answered 426, or "Swole's server
 * is slow to answer" when its last call timed out (not offline): its own component, so a command's
 * round trip re-renders this line alone.
 */
export function WaitingToSync() {
  const { engine } = useUserScope();
  const pending = usePendingCount(engine);
  const blocked = useSyncBlocked(engine);
  if (blocked === 'upgrade') return <Label tone="accent">Update Swole to keep syncing</Label>;
  if (blocked === 'timeout') return <Label tone="accent">{pending > 0 ? `${pending} waiting to sync: Swole's server is slow to answer` : "Swole's server is slow to answer"}</Label>;
  return pending > 0 ? <Label>{`${pending} waiting to sync`}</Label> : null;
}

/** Commands waiting on sync (their preview's parent went); re-reads only when that list changes. */
function useConflicted(engine: Engine): { changeId: string; command: string }[] {
  return useLocal(engine, ['_pending'], () => engine.conflicted(), [], () => engine.conflicted().map((c) => c.changeId).join(','));
}

/**
 * "Waiting on sync" (build spec §5.5): a change whose preview the phone can't show, because what it
 * changes was removed here or elsewhere. It stays until the server answers; a refusal moves it to
 * "Couldn't sync".
 */
export function WaitingOnSync({ style }: { style?: object }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const waiting = useConflicted(engine);
  if (!waiting.length) return null;
  return (
    <View style={[{ gap: t.space.sm }, style]}>
      <Label>Waiting on sync</Label>
      {waiting.map((w) => (
        <View
          key={w.changeId}
          style={{ gap: t.space.xs, padding: t.space.md, borderRadius: t.radius.sm, borderWidth: t.effects.stroke, borderColor: t.colors.line, backgroundColor: t.colors.surface }}
        >
          <Body>{commandByName(w.command)?.title ?? w.command}</Body>
          <Body tone="muted">What it changes was removed here or on another device. It shows again, or moves to Couldn't sync, once Swole has synced.</Body>
        </View>
      ))}
    </View>
  );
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
