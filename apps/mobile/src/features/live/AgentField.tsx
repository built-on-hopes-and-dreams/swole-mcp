import type { PropsWithChildren } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { SyncEntity } from '@swole/shared';
import { useAgentEditView } from '../../data/useAgentEdits';
import { AgentEditScope, LiveMark } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * One field of a document shown inside something else (the star on a row of the exercise list,
 * the pinned note on an exercise in a workout). A thin line sweeps along it while an agent edits
 * the document, and it glows with "Claude edited" when the agent changes that field. Like a list
 * row, it doesn't speak to screen readers: the screen that opens the document does.
 */
export function AgentField({
  entity,
  id,
  path,
  style,
  children,
}: PropsWithChildren<{ entity: SyncEntity; id: string; path: string; style?: StyleProp<ViewStyle> }>) {
  const { agentEdits } = useUserScope();
  const agent = useAgentEditView(agentEdits, entity, id);
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what={entity} bar="thin" announce={false}>
      <LiveMark path={path} style={style}>
        {children}
      </LiveMark>
    </AgentEditScope>
  );
}
