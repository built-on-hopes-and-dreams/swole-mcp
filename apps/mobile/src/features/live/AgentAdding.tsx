import { useIsFocused } from 'expo-router';
import { useLiveAdding } from '../../data/useMarks';
import { AddingRow } from '../../ui/AgentEdit';
import { useUserScope } from '../../user/UserScope';

/**
 * At the top of a list of documents: a row for each one an agent is creating right now, so the
 * list shows the work starting before the new row lands (ADR 0030). `thing` names one with its
 * article ("a template"); `root` is the documents' table.
 */
export function AgentAdding({ root, thing }: { root: string; thing: string }) {
  const { marks } = useUserScope();
  const adding = useLiveAdding(marks, root);
  const focused = useIsFocused();
  return adding.map((a) => <AddingRow key={a.id} by={a.by} thing={thing} announce={focused} />);
}
