import { AttributionsList } from '../../../../features/account/Attributions';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';

/** Profile > Attributions (lifestyle X-10): the datasets behind the app and their licences. */
export default function AttributionsPage() {
  return (
    <Screen>
      <PageHeader eyebrow="Profile" title="Attributions" sub="The data behind Swole and its licences." />
      <AttributionsList />
    </Screen>
  );
}
