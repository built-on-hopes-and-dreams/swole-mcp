import { router } from 'expo-router';
import { Share, View } from 'react-native';
import type { ConnectedAgent } from '@swole/shared';
import { useAgents } from '../../../../../features/agents/data';
import { scopeSummary } from '../../../../../features/agents/present';
import { env } from '../../../../../lib/env';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useAgo } from '../../../../../ui/Ago';
import { GhostButton } from '../../../../../ui/Button';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { Body, Label } from '../../../../../ui/Text';

/** Profile > Connected agents: every AI agent the user let in, and how to add one (ADR 0026). */
export default function AgentsScreen() {
  const t = useTheme();
  const q = useAgents();
  const agents = q.data;
  const url = `${env.apiBaseUrl}/mcp`;

  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Connected agents" about="AI agents you let read or change your training. Every change they make shows here and can be undone." />
      {agents === undefined ? (
        q.isError ? (
          <Body tone="danger" accessibilityLiveRegion="polite">Couldn't load your agents. {q.error.message}</Body>
        ) : (
          <View style={{ gap: t.space.md }} accessibilityLabel="Loading agents">
            <Skeleton width="60%" height={18} />
            <Skeleton width="85%" height={22} />
          </View>
        )
      ) : agents.length === 0 ? (
        <Body tone="muted">No agents connected yet.</Body>
      ) : (
        <NavList>
          {agents.map((a) => (
            <AgentLink key={a.clientId} agent={a} />
          ))}
        </NavList>
      )}

      <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
        <Label>Connect an agent</Label>
        <Body>Add Swole as a custom connector in your agent's settings, with this address. It sends you to a page to sign in and pick what it may do.</Body>
        <Body weight="700" selectable accessibilityLabel={`Connector address: ${url}`} style={{ marginVertical: t.space.sm }}>
          {url}
        </Body>
        <GhostButton label="Share address" onPress={() => Share.share({ message: url })} style={{ alignSelf: 'flex-start' }} />
      </View>
    </Screen>
  );
}

/** One agent; its "used … ago" keeps its own clock, so the list never redraws each minute. */
function AgentLink({ agent: a }: { agent: ConnectedAgent }) {
  return (
    <NavRow
      glyph="agent"
      title={a.name}
      detail={`${scopeSummary(a.scopes, a.permissionsSet)} · used ${useAgo(a.lastUsedAt)}`}
      onPress={() => router.push({ pathname: '/profile/agents/[clientId]', params: { clientId: a.clientId } })}
    />
  );
}
