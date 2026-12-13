import { TabPlaceholder } from '../../../../features/tabs/TabPlaceholder';

export default function Network() {
  return (
    <TabPlaceholder
      title="Network"
      sub="Train alongside the people you know."
      planned={[{ title: 'Friends', line: 'Add friends and see how their training is going' }]}
    />
  );
}
