import { TabPlaceholder } from '../../../../features/tabs/TabPlaceholder';

export default function Library() {
  return (
    <TabPlaceholder
      title="Library"
      sub="Everything you train from."
      planned={[
        { title: 'Templates', line: 'Saved workouts to start in one tap' },
        { title: 'Routines', line: 'Weekly plans built from templates' },
        { title: 'Exercises', line: 'The full catalog with how-to and muscles' },
      ]}
    />
  );
}
