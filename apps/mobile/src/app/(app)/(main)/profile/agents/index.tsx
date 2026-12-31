import { router } from 'expo-router';
import { Share, View } from 'react-native';
import type { ConnectedAgent } from '@swole/shared';
import { useAgents } from '../../../../../features/agents/data';
import { scopeSummary } from '../../../../../features/agents/present';
import { env } from '../../../../../lib/env';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useAgo } from '../../../../../ui/Ago';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { GroupRow } from '../../../../../ui/FormGroup';
import { Section } from '../../../../../ui/Section';
import { Body, Label } from '../../../../../ui/Text';
import { whyFailed } from '../../../../../ui/notice/notSaved';

/** Profile > Connected agents: every AI agent the user let in, and how to add one (ADR 0026). */
export default function AgentsScreen() {
  const t = useTheme();
  const q = useAgents();
  const agents = q.data;
  const url = `${env.apiBaseUrl}/mcp`;

  return (
    <Screen title="Connected agents">
      {agents === undefined ? (
        q.isError ? (
          <Body tone="danger" accessibilityLiveRegion="polite">Couldn't load your agents. {whyFailed(q.error)}</Body>
        ) : (
          <View style={{ gap: t.space.md }} accessibilityLabel="Loading agents">
            <Skeleton width="60%" height={18} />
            <Skeleton width="85%" height={22} />
          </View>
        )
      ) : agents.length === 0 ? (
        <Body tone="muted">No agents connected</Body>
      ) : (
        <NavList>
          {agents.map((a) => (
            <AgentLink key={a.clientId} agent={a} />
          ))}
        </NavList>
      )}

      <View style={{ marginTop: t.space.xl }}>
        <Section title="Connect an agent" about="Add this address as a custom connector in your agent's settings.">
          <GroupRow>
            <Label>Connector address</Label>
            <Body selectable accessibilityLabel={`Connector address: ${url}`}>{url}</Body>
          </GroupRow>
          <NavRow glyph="share" title="Share address" tone="accent" onPress={() => void Share.share({ message: url })} />
        </Section>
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
