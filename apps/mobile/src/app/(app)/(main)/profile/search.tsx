import { ModelLine } from '../../../../features/models/ModelLine';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/** The on-device search models (ADR 0027): both download only on Wi-Fi while the app is open. */
export default function SearchSettings() {
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Search" about="Runs on this phone, offline. Downloads only on Wi-Fi while the app is open." />
      <ModelLine
        kind="meaning"
        title="Meaning search"
        about="Finds exercises by what you mean, not only the words you type."
        idle="Downloads on Wi-Fi the first time you search."
        startLabel="Download"
      />
      <ModelLine
        kind="assistant"
        title="Search assistant"
        about="Suggests filters from what you type and fills in new exercises from their name. Everything it suggests can be removed."
        idle="Off"
        startLabel="Turn on"
      />
    </Screen>
  );
}
