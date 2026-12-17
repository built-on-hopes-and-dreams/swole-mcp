import { useIsFocused } from 'expo-router';
import type { SyncEntity } from '@swole/shared';
import { useAgentAdding } from '../../data/useAgentEdits';
import { AddingRow } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * At the top of a list of documents: a row for each one an agent is creating right now, so the
 * list shows the work starting before the new row lands (ADR 0030). `thing` names one with its
 * article ("a template").
 */
export function AgentAdding({ entity, thing }: { entity: SyncEntity; thing: string }) {
  const { agentEdits } = useUserScope();
  const adding = useAgentAdding(agentEdits, entity);
  const focused = useIsFocused();
  return adding.map((a) => <AddingRow key={a.id} by={a.by} thing={thing} announce={focused} />);
}
