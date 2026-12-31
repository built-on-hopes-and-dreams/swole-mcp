import { Chip } from './Chip';
import { ChipWrap } from './ChipWrap';
import { useChoices, type Choice } from './MultiSelectField';

/** Any number of a list, where only what is chosen shows: each with a cross that takes it off, and one button that opens the list to tick. */
export function PickedChips<V extends string>({ label, add, kicker, options, value, onChange }: { /** What they are ("Tags"). */ label: string; /** The button that opens the list ("Add tag"). */ add: string; /** Over the list's title. */ kicker: string; options: readonly (Choice<V> & { /** What stands behind its name once chosen, where the app chose it ("added for you"). */ why?: string })[]; value: readonly V[]; onChange: (value: V[]) => void }) {
  const open = useChoices();
  return (
    <ChipWrap label={label}>
      {options
        .filter((o) => value.includes(o.value))
        .map((o) => (
          <Chip key={o.value} label={o.why ? `${o.label} · ${o.why}` : o.label} end="close" accessibilityLabel={`Remove ${o.label}`} onPress={() => onChange(value.filter((v) => v !== o.value))} />
        ))}
      <Chip label={add} glyph="plus" active onPress={() => void open({ kicker, title: label, options, value, onChange })} />
    </ChipWrap>
  );
}
