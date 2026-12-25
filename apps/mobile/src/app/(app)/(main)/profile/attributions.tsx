import { AttributionsList } from '../../../../features/account/Attributions';
import { Screen } from '../../../../ui/Screen';

/** Profile > Attributions (lifestyle X-10): the datasets behind the app and their licences. */
export default function AttributionsPage() {
  return (
    <Screen title="Attributions">
      <AttributionsList />
    </Screen>
  );
}
