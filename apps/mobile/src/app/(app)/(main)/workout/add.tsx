import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { catalog } from '../../../../features/exercises/catalog';
import { useWorkoutActions } from '../../../../features/workout/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { IconButton } from '../../../../ui/IconButton';
import { Body, Display, Label } from '../../../../ui/Text';

/** DUMMY add/replace exercise picker in a bottom drawer. The real flow (search, filters, muscle map) is designed next. */
export default function AddExercise() {
  const t = useTheme();
  const { replace } = useLocalSearchParams<{ replace?: string }>();
  return (
    <Drawer
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{replace ? 'Replace' : 'Add'}</Label>
          <Display size={40}>Exercise</Display>
          <Body tone="muted">Placeholder list. Search and filters come with the real catalog.</Body>
        </View>
      }
    >
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.xl }}>
        <Rows replace={replace} />
      </ScrollView>
    </Drawer>
  );
}

function Rows({ replace }: { replace?: string }) {
  const t = useTheme();
  const actions = useWorkoutActions();
  const drawer = useDrawer();
  return (
    <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>
      {catalog.all().map((ex) => (
        <View key={ex.id} style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: t.colors.line }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${replace ? 'Replace with' : 'Add'} ${ex.name}`}
            onPress={() => {
              // Change the workout now; the card is there as the drawer slides away.
              if (replace) actions.replaceExercise(replace, ex);
              else actions.addExercise(ex);
              drawer.close();
            }}
            style={({ pressed }) => ({ flex: 1, gap: 4, paddingVertical: t.space.md, backgroundColor: pressed ? t.colors.surface : 'transparent' })}
          >
            <Label>{ex.equipment.join(' · ')}</Label>
            <Body weight="700" style={{ fontSize: 18 }} numberOfLines={1}>
              {ex.name}
            </Body>
          </Pressable>
          <IconButton glyph="info" accessibilityLabel={`About ${ex.name}`} onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: ex.id } })} />
        </View>
      ))}
    </View>
  );
}
