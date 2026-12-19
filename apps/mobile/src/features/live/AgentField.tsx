import type { PropsWithChildren } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { FieldMark } from '../../data/marks';
import { useLiveMarkView } from '../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * One field of a document shown inside something else (the star on a row of the exercise list,
 * the pinned note on an exercise in a workout). A thin line sweeps along it while an agent edits
 * the document, and it glows with "Claude edited" when the agent changes that field. Like a list
 * row, it doesn't speak to screen readers: the screen that opens the document does.
 */
export function AgentField({
  root,
  id,
  field,
  what,
  style,
  children,
}: PropsWithChildren<{ root: string; id: string; field: FieldMark; /** Names the document for screen readers ("exercise"). */ what: string; style?: StyleProp<ViewStyle> }>) {
  const { marks } = useUserScope();
  const agent = useLiveMarkView(marks, root, id);
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what={what} bar="thin" announce={false}>
      <LiveMark field={field} style={style}>
        {children}
      </LiveMark>
    </AgentEditScope>
  );
}
