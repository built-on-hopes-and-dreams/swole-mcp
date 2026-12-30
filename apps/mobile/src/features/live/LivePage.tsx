import type { ComponentProps } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { useLiveMarkView } from '../../data/useMarks';
import { AgentEditScope } from '../../ui/AgentEdit';
import { Screen } from '../../ui/Screen';

/** The page of one saved thing (a workout, a template, a routine): a screen that shows an agent's change where it lands. */
export function LivePage({ agent, what, ...screen }: { agent: Pick<ReturnType<typeof useLiveMarkView>, 'editing' | 'shown'>; what: string } & ComponentProps<typeof Screen>) {
  const insets = useSafeAreaInsets();
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what={what} inset={insets.top} style={{ flex: 1 }}>
      <Screen {...screen} />
    </AgentEditScope>
  );
}
