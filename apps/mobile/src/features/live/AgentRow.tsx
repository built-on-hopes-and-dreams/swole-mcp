import type { PropsWithChildren } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { SyncEntity } from '@swole/shared';
import { touches, type AgentEdit } from '../../data/agentEdits';
import { useAgentEditView, useServerDrawnEditView } from '../../data/useAgentEdits';
import { LiveRow } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * One document as a row in a list (Library > Templates, a workout in history): it shimmers while an
 * agent is editing it, then glows with "Claude edited" (or "added") for a moment, as an open editor
 * does. `id` null: nothing of the user's to follow. `only`: the parts of the document the row shows;
 * a change to none of them lights nothing. `drawnAt`: for a row drawn from a server read, when the
 * read on screen came back (0 while a read is running); a change stored after it waits until a
 * newer read is drawn, and is dropped if that takes longer than the tag would have stayed.
 */
export function AgentRow({
  entity,
  id,
  only,
  drawnAt,
  style,
  radius,
  children,
}: PropsWithChildren<{ entity: SyncEntity; id: string | null; only?: readonly string[]; drawnAt?: number; style?: StyleProp<ViewStyle>; /** The glow's corners: a card's radius. */ radius?: number }>) {
  const row = { entity, id, only, style, radius, children };
  return drawnAt === undefined ? <PhoneRow {...row} /> : <ServerRow {...row} drawnAt={drawnAt} />;
}

type RowProps = PropsWithChildren<{ entity: SyncEntity; id: string | null; only?: readonly string[]; style?: StyleProp<ViewStyle>; radius?: number }>;

function PhoneRow(p: RowProps) {
  const { agentEdits } = useUserScope();
  return <Row {...p} agent={useAgentEditView(agentEdits, p.entity, p.id)} />;
}

function ServerRow({ drawnAt, ...p }: RowProps & { drawnAt: number }) {
  const { agentEdits } = useUserScope();
  return <Row {...p} agent={useServerDrawnEditView(agentEdits, p.entity, p.id, drawnAt)} />;
}

function Row({ only, style, radius, children, agent }: RowProps & { agent: { editing: string | null; shown: AgentEdit | null } }) {
  const shown = agent.shown && (!only || agent.shown.paths.some((p) => only.some((m) => touches(m, p)))) ? agent.shown : null;
  return (
    <LiveRow editing={agent.editing} shown={shown} style={style} radius={radius}>
      {children}
    </LiveRow>
  );
}
