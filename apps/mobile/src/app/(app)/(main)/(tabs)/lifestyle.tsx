import { TabPlaceholder } from '../../../../features/tabs/TabPlaceholder';

export default function Lifestyle() {
  return (
    <TabPlaceholder
      tab="lifestyle"
      title="Lifestyle"
      sub="What happens between sessions."
      planned={[
        { title: 'Diet', line: 'What you eat, day by day' },
        { title: 'Sleep', line: 'How long and how well you slept' },
        { title: 'Body measurements', line: 'Weight, waist, arms and more over time' },
      ]}
    />
  );
}
