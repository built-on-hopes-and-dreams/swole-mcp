import { View } from 'react-native';
import { BODY_ATTRIBUTIONS, COOKING_ATTRIBUTIONS, EXERCISE_ATTRIBUTIONS, FOOD_ATTRIBUTIONS, ICON_ATTRIBUTIONS, referenceAttributions, type Attribution } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GroupRow } from '../../ui/FormGroup';
import { Section } from '../../ui/Section';
import { Body, Label } from '../../ui/Text';

function Entry({ title, lines }: { title: string; lines: readonly string[] }) {
  const t = useTheme();
  return (
    <GroupRow>
      <View accessible accessibilityLabel={[title, ...lines].join('. ')} style={{ gap: t.space.xxs }}>
        <Body>{title}</Body>
        {lines.map((l) => (
          <Label key={l}>{l}</Label>
        ))}
      </View>
    </GroupRow>
  );
}

function Group({ title, items }: { title: string; items: readonly Attribution[] }) {
  return (
    <Section title={title}>
      {items.map((a) => (
        <Entry key={a.id} title={a.title} lines={[`Licence: ${a.licence}`]} />
      ))}
    </Section>
  );
}

/**
 * Profile > Attributions (lifestyle X-10, 2.10): every dataset the app shows values from, with its
 * licence, from the shared list (attributions.ts): food tables and Open Food Facts, what the Indian
 * dishes are cooked with, each nutrient reference set with the documents its values come from (or
 * "not entered"), the exercise catalogue, the 3D body and the icon set.
 */
export function AttributionsList() {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xl }}>
      <Group title="Food data" items={FOOD_ATTRIBUTIONS} />
      <Group title="Cooking and measures" items={COOKING_ATTRIBUTIONS} />
      <Section title="Nutrient references">
        {referenceAttributions().map((r) => (
          <Entry key={r.set} title={r.label} lines={r.values ? [`${r.values} values`, ...r.sources] : ['No values yet']} />
        ))}
      </Section>
      <Group title="Exercises" items={EXERCISE_ATTRIBUTIONS} />
      <Group title="3D body" items={BODY_ATTRIBUTIONS} />
      <Group title="Icons" items={ICON_ATTRIBUTIONS} />
    </View>
  );
}
