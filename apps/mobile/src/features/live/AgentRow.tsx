import type { PropsWithChildren } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { SyncEntity } from '@swole/shared';
import { useAgentEditView } from '../../data/useAgentEdits';
import { LiveRow } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * One document as a row in a list (Library > Templates, a workout in history): it shimmers while an
 * agent is editing it, then glows with "Claude edited" for a moment, as an open editor does.
 */
export function AgentRow({ entity, id, style, children }: PropsWithChildren<{ entity: SyncEntity; id: string; style?: StyleProp<ViewStyle> }>) {
  const { agentEdits } = useUserScope();
  const agent = useAgentEditView(agentEdits, entity, id);
  return (
    <LiveRow editing={agent.editing} shown={agent.shown} style={style}>
      {children}
    </LiveRow>
  );
}
