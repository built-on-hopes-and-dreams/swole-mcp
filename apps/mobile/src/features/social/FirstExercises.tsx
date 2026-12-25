import { View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Body } from '../../ui/Text';

/**
 * What a workout held, on two lines at most however long it was: its first two exercises and how many more. A long
 * name gives way, never the count. Every exercise is on the post's own page.
 */
export function FirstExercises({ names }: { names: readonly string[] }) {
  const t = useTheme();
  const [first, second] = names;
  const more = names.length - 2;
  if (first === undefined) return <Body tone="muted">No exercises</Body>;
  const says = second === undefined ? first : more > 0 ? `${first}, ${second} and ${more} more` : `${first} and ${second}`;
  return (
    // The second name and the count stay together: beside the first when they fit, else under it.
    <View accessible accessibilityLabel={says} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.xs }}>
      <Body tone="muted" numberOfLines={second === undefined ? 2 : 1} style={{ maxWidth: '100%' }}>
        {more > 0 ? `${first},` : first}
      </Body>
      {second === undefined ? null : (
        <View style={{ flexDirection: 'row', gap: t.space.xs, maxWidth: '100%' }}>
          {more > 0 ? null : <Body tone="muted">and</Body>}
          <Body tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {second}
          </Body>
          {more > 0 ? <Body tone="muted">{`and ${more} more`}</Body> : null}
        </View>
      )}
    </View>
  );
}
