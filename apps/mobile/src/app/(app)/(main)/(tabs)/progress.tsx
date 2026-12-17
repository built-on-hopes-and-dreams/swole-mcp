import { TabPlaceholder } from '../../../../features/tabs/TabPlaceholder';

export default function Progress() {
  return (
    <TabPlaceholder
      tab="progress"
      title="Progress"
      sub="Where your training is heading."
      planned={[
        { title: 'Workout history', line: 'Every session you have finished' },
        { title: 'Analysis', line: 'Volume, strength and trends over weeks' },
      ]}
    />
  );
}
