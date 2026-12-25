import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { AGENT_SCOPES, SCOPE_LABELS, toggledScopes, type AgentScope, type ConnectedAgent } from '@swole/shared';
import { ApiError } from '../../../../../api/request';
import { ChangeList } from '../../../../../features/agents/ChangeList';
import { useAgents, useDisconnectAgent, useOlderChanges, useSetAgentScopes, useUndoChange } from '../../../../../features/agents/data';
import { undoErrorMessage } from '../../../../../features/agents/present';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useAgo } from '../../../../../ui/Ago';
import { GhostButton } from '../../../../../ui/Button';
import { NavList } from '../../../../../ui/NavRow';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { Body, Label } from '../../../../../ui/Text';
import { ToggleRow } from '../../../../../ui/ToggleRow';
import { useDialog } from '../../../../../ui/dialog/DialogHost';

/**
 * One connected agent: what it may do (applies on its next call), its recent changes with undo,
 * and disconnect. Every edit shows at once and is put back if the server says no.
 */
export default function AgentScreen() {
  const t = useTheme();
  const dialog = useDialog();
  const { clientId } = useLocalSearchParams<{ clientId: string }>();
  const q = useAgents();
  const agent = q.data?.find((a) => a.clientId === clientId);
  const setScopes = useSetAgentScopes(clientId);
  const disconnect = useDisconnectAgent(clientId);
  const undo = useUndoChange();
  const older = useOlderChanges(clientId, agent?.recentChanges ?? []);

  if (!agent) {
    return (
      <Screen>
        <PageHeader eyebrow="Connected agents" title={q.data ? 'Not connected' : ''} />
        {q.data ? (
          <Body tone="muted">This agent isn't connected any more.</Body>
        ) : q.isError ? (
          <Body tone="danger">Couldn't load this agent. {q.error.message}</Body>
        ) : (
          <View style={{ gap: t.space.md }} accessibilityLabel="Loading agent">
            <Skeleton width="70%" height={22} />
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        )}
      </Screen>
    );
  }

  const toggle = (s: AgentScope) => {
    // A scope that needs another brings it along (write:body with read:health), as on the consent page.
    setScopes.mutate(toggledScopes(agent.scopes, s));
  };

  const confirmDisconnect = async () => {
    const yes = await dialog.confirm({
      title: `Disconnect ${agent.name}?`,
      message: `It loses access straight away. Changes it already made stay; undo them first if you want them gone. To use it again, connect it from ${agent.name}.`,
      confirmLabel: 'Disconnect',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    if (!yes) return;
    disconnect.mutate();
    router.back();
  };

  const confirmUndo = async (changeId: string) => {
    const yes = await dialog.confirm({
      title: 'Undo this change?',
      message: 'Everything it touched goes back to how it was before. Anything edited since is left alone.',
      confirmLabel: 'Undo',
      cancelLabel: 'Keep it',
    });
    if (yes) undo.mutate(changeId);
  };

  const undoError = undo.error instanceof ApiError ? undoErrorMessage(undo.error.code, undo.error.message) : undo.error?.message;

  return (
    <Screen>
      <AgentHeader agent={agent} />
      {setScopes.isError ? (
        <Body tone="danger" accessibilityLiveRegion="polite" style={{ marginBottom: t.space.md }}>
          That permission change didn't save and was undone. {setScopes.error.message}
        </Body>
      ) : null}

      {agent.permissionsSet ? null : (
        <Body tone="danger" style={{ marginBottom: t.space.md }}>
          You approved it, but what it may do wasn't saved, so it can't use Swole yet. Pick below; reading is always on once you do.
        </Body>
      )}
      <Label style={{ marginBottom: t.space.sm }}>What it may do</Label>
      <NavList>
        {AGENT_SCOPES.map((s) =>
          s === 'read' ? (
            agent.permissionsSet ? (
              <ToggleRow key={s} label={SCOPE_LABELS[s].label} detail={SCOPE_LABELS[s].detail} checked locked="Always on while the agent is connected." />
            ) : (
              <ToggleRow key={s} label={SCOPE_LABELS[s].label} detail={SCOPE_LABELS[s].detail} checked={false} onToggle={() => setScopes.mutate(['read'])} />
            )
          ) : (
            <ToggleRow key={s} label={SCOPE_LABELS[s].label} detail={SCOPE_LABELS[s].detail} checked={agent.scopes.includes(s)} onToggle={() => toggle(s)} />
          ),
        )}
      </NavList>

      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>Recent changes</Label>
        {undoError ? (
          <Body tone="danger" accessibilityLiveRegion="polite">{undoError}</Body>
        ) : undo.isSuccess ? (
          <Body tone="success" accessibilityLiveRegion="polite">Undone.</Body>
        ) : null}
        <ChangeList changes={[...agent.recentChanges, ...older.changes]} onUndo={confirmUndo} undoing={undo.isPending ? (undo.variables ?? null) : null} />
        {older.error ? (
          <Body tone="danger" accessibilityLiveRegion="polite">Couldn't load older changes. {older.error.message}</Body>
        ) : null}
        {older.mayHaveMore ? (
          <GhostButton label={older.loading ? 'Loading…' : 'Show older'} disabled={older.loading} onPress={() => void older.loadMore()} style={{ alignSelf: 'flex-start' }} />
        ) : null}
      </View>

      <View style={{ marginTop: t.space.xl }}>
        <GhostButton label="Disconnect" tone="danger" onPress={confirmDisconnect} />
      </View>
    </Screen>
  );
}

/** The agent's name and times; the times keep their own clock, so the page never redraws each minute. */
function AgentHeader({ agent }: { agent: ConnectedAgent }) {
  return <PageHeader eyebrow="Connected agents" title={agent.name} sub={`Connected ${useAgo(agent.connectedAt)} · last used ${useAgo(agent.lastUsedAt)}`} />;
}
