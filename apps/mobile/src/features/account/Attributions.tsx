import { View } from 'react-native';
import { BODY_ATTRIBUTIONS, COOKING_ATTRIBUTIONS, EXERCISE_ATTRIBUTIONS, FOOD_ATTRIBUTIONS, referenceAttributions, type Attribution } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Body, Kicker, Label } from '../../ui/Text';

function Entry({ title, lines }: { title: string; lines: readonly string[] }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={[title, ...lines].join('. ')} style={{ gap: t.space.xs / 2, paddingVertical: t.space.sm, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <Body>{title}</Body>
      {lines.map((l) => (
        <Label key={l}>{l}</Label>
      ))}
    </View>
  );
}

function Group({ title, about, items }: { title: string; about: string; items: readonly Attribution[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xs }}>
      <Kicker>{title}</Kicker>
      <Label>{about}</Label>
      {items.map((a) => (
        <Entry key={a.id} title={a.title} lines={[`Licence: ${a.licence}`]} />
      ))}
    </View>
  );
}

/**
 * Profile > Attributions (lifestyle X-10, 2.10): every dataset the app shows values from, with its
 * licence, from the shared list (attributions.ts): food tables and Open Food Facts, what the Indian
 * dishes are cooked with, each nutrient reference set with the documents its values come from (or
 * "not entered"), the exercise catalogue, and the 3D body.
 */
export function AttributionsList() {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xl }}>
      <Group title="Food data" about="Every food shows its source. Scanned products come from Open Food Facts." items={FOOD_ATTRIBUTIONS} />
      <Group title="Cooking and measures" about="How the Indian dishes are computed from raw ingredients, and household measures." items={COOKING_ATTRIBUTIONS} />
      <View style={{ gap: t.space.xs }}>
        <Kicker>Nutrient references</Kicker>
        <Label>What a day’s nutrients are shown against, in the set you pick in Profile, Lifestyle.</Label>
        {referenceAttributions().map((r) => (
          <Entry key={r.set} title={r.label} lines={r.values ? [`${r.values} values`, ...r.sources] : ['Not entered: no values from this set yet']} />
        ))}
      </View>
      <Group title="Exercises" about="The exercise catalogue." items={EXERCISE_ATTRIBUTIONS} />
      <Group title="3D body" about="The muscles you turn and tap." items={BODY_ATTRIBUTIONS} />
    </View>
  );
}
