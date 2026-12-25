import { NavList } from '../../../../ui/NavRow';
import { ModelLine } from '../../../../features/models/ModelLine';
import { Screen } from '../../../../ui/Screen';

/** The on-device search models (ADR 0027): both download only on Wi-Fi while the app is open. */
export default function SearchSettings() {
  return (
    <Screen title="Search">
      <NavList>
      <ModelLine
        kind="meaning"
        title="Meaning search"
        idle="Downloads on Wi-Fi when you first search"
        startLabel="Download"
      />
      <ModelLine
        kind="assistant"
        title="Search assistant"
        idle="Off"
        startLabel="Turn on"
      />
      </NavList>
    </Screen>
  );
}
