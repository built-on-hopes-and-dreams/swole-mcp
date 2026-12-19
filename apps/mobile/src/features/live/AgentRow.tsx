import type { PropsWithChildren } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { touches, type FieldMark, type LiveEdit } from '../../data/marks';
import { useLiveMarkView, useServerDrawnMarkView } from '../../data/useMarks';
import { LiveRow } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * One document as a row in a list (Library > Templates, a workout in history): it shimmers while an
 * agent is editing it, then glows with "Claude edited" (or "added") for a moment, as an open editor
 * does. `root` is the document's table, `id` its docId (null: nothing of the user's to follow). `only`: the fields the row shows;
 * a change to none of them lights nothing. `drawnAt`: for a row drawn from a server read, when the
 * read on screen came back (0 while a read is running); a change stored after it waits until a
 * newer read is drawn, and is dropped if that takes longer than the tag would have stayed.
 */
export function AgentRow({
  root,
  id,
  only,
  drawnAt,
  style,
  radius,
  children,
}: PropsWithChildren<{ root: string; id: string | null; only?: readonly FieldMark[]; drawnAt?: number; style?: StyleProp<ViewStyle>; /** The glow's corners: a card's radius. */ radius?: number }>) {
  const row = { root, id, only, style, radius, children };
  return drawnAt === undefined ? <PhoneRow {...row} /> : <ServerRow {...row} drawnAt={drawnAt} />;
}

type RowProps = PropsWithChildren<{ root: string; id: string | null; only?: readonly FieldMark[]; style?: StyleProp<ViewStyle>; radius?: number }>;

function PhoneRow(p: RowProps) {
  const { marks } = useUserScope();
  return <Row {...p} agent={useLiveMarkView(marks, p.root, p.id)} />;
}

function ServerRow({ drawnAt, ...p }: RowProps & { drawnAt: number }) {
  const { marks } = useUserScope();
  return <Row {...p} agent={useServerDrawnMarkView(marks, p.root, p.id, drawnAt)} />;
}

function Row({ only, style, radius, children, agent }: RowProps & { agent: { editing: string | null; shown: LiveEdit | null } }) {
  const shown = agent.shown && (!only || agent.shown.changes.some((c) => only.some((m) => touches(m, c)))) ? agent.shown : null;
  return (
    <LiveRow editing={agent.editing} shown={shown} style={style} radius={radius}>
      {children}
    </LiveRow>
  );
}
