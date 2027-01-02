import { ModelLine } from '../../../../features/models/ModelLine';
import { NavList } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';

/** The on-device assistant (ADR 0027): it fills in a new exercise from its name and reads a described meal. */
export default function AssistantSettings() {
  return (
    <Screen title="Assistant">
      <NavList>
        <ModelLine kind="assistant" title="On-device assistant" about="Fills in a new exercise from its name, and finds the foods in a meal you describe. It runs on this phone." idle="Off" startLabel="Turn on" />
      </NavList>
    </Screen>
  );
}
