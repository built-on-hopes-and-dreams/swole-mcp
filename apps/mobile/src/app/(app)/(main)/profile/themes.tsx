import { View } from 'react-native';
import { chooseTheme } from '../../../../theme/chosen';
import { THEMES, useTheme } from '../../../../theme/ThemeProvider';
import { Screen } from '../../../../ui/Screen';
import { ThemeCard } from '../../../../ui/ThemeCard';

/** How the app looks (ADR 0075): a card per theme, two to a row. A tap changes the whole app at once; the choice stays on this phone. */
export default function Themes() {
  const t = useTheme();
  const rows = Array.from({ length: Math.ceil(THEMES.length / 2) }, (_, i) => THEMES.slice(i * 2, i * 2 + 2));
  return (
    <Screen title="Themes">
      <View accessibilityRole="radiogroup" style={{ gap: t.space.md }}>
        {rows.map((row) => (
          <View key={row[0]!.id} style={{ flexDirection: 'row', gap: t.space.md }}>
            {row.map((x) => (
              <ThemeCard key={x.id} theme={x} on={x.id === t.id} onPress={() => chooseTheme(x.id)} />
            ))}
            {row.length < 2 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>
    </Screen>
  );
}
