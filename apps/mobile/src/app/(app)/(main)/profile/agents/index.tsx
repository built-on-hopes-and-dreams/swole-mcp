import { router } from 'expo-router';
import { Share, View } from 'react-native';
import { useAgents } from '../../../../../features/agents/data';
import { agoLabel, scopeSummary } from '../../../../../features/agents/present';
import { env } from '../../../../../lib/env';
import { useNow } from '../../../../../lib/useNow';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../../ui/Button';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { Body, Label } from '../../../../../ui/Text';

/** Profile > Connected agents: every AI agent the user let in, and how to add one (ADR 0026). */
export default function AgentsScreen() {
  const t = useTheme();
  const now = useNow(60_000);
  const q = useAgents();
  const agents = q.data;
  const url = `${env.apiBaseUrl}/mcp`;

  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Connected agents" sub="AI agents you let read or change your training. Every change they make shows here and can be undone." />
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
            <NavRow
              key={a.clientId}
              label={`${a.name} · used ${agoLabel(a.lastUsedAt, now)}`}
              value={scopeSummary(a.scopes, a.permissionsSet)}
              onPress={() => router.push({ pathname: '/profile/agents/[clientId]', params: { clientId: a.clientId } })}
            />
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
