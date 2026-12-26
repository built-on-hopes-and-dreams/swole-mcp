import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { GhostButton } from './Button';
import { useDialog } from './dialog/DialogHost';
import { FieldFrame, fieldTextStyle, type About } from './FieldFrame';
import { usePlace } from './FormGroup';
import { IconButton } from './IconButton';
import { useKeyboardsGone } from './keyboard/useKeyboardsGone';
import { rowHeight } from './nest';
import { SearchField } from './SearchField';
import { SheetTitle } from './SheetTitle';
import { Body } from './Text';

export interface Choice<V extends string = string> {
  value: V;
  label: string;
  /** What it is made of (a muscle group's muscles), behind an arrow. Ticking the whole unticks its parts, and the other way round. */
  parts?: readonly { value: V; label: string }[];
}

/** Lists longer than this can be searched. */
const SEARCH_FROM = 12;

/** Opens a list to tick any number of, in a sheet that stays open until Done. Each tick is told at once. */
export function useChoices() {
  const dialog = useDialog();
  const keyboardsGone = useKeyboardsGone();
  return async <V extends string>(o: { kicker: string; title: string; options: readonly Choice<V>[]; value: readonly V[]; onChange: (value: V[]) => void }) => {
    await keyboardsGone();
    dialog.sheet((close) => <ChoiceSheet {...o} close={() => close()} />);
  };
}

/** Any number of a list, in one row: what is chosen, and the list behind a tap. */
export function MultiSelectField<V extends string>({
  label,
  kicker,
  value,
  options,
  onOpen,
  onChange,
  placeholder = 'None',
  error,
  hint,
  about,
}: {
  label: string;
  /** What the choice is for, over the list's title. */
  kicker: string;
  value: readonly V[];
  options: readonly Choice<V>[];
  /** The list is opening: from here on the choice is the user's. */
  onOpen?: () => void;
  onChange: (value: V[]) => void;
  placeholder?: string;
  about?: About;
  error?: string | null;
  hint?: string;
}) {
  const t = useTheme();
  const open = useChoices();
  const grouped = usePlace() !== 'none';
  // In the list's order, not the order they were ticked in.
  const chosen = options.flatMap((o) => [o, ...(o.parts ?? [])]).filter((o) => value.includes(o.value)).map((o) => o.label);
  return (
    <FieldFrame label={label} about={about} error={error} hint={hint}>
      <Pressable
        onPress={() => {
          onOpen?.();
          void open({ kicker, title: label, options, value, onChange });
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen.join(', ') || placeholder}`}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}
      >
        <Body style={[fieldTextStyle(t, grouped), { flex: 1 }, !chosen.length && { color: t.colors.inkMuted }]} numberOfLines={2}>
          {chosen.join(', ') || placeholder}
        </Body>
        <Glyph name="chevron.down" size={18} color={t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}

function ChoiceSheet<V extends string>({ kicker, title, options, value, onChange, close }: { kicker: string; title: string; options: readonly Choice<V>[]; value: readonly V[]; onChange: (value: V[]) => void; close: () => void }) {
  const t = useTheme();
  // The sheet stands outside the form, so it keeps the ticks itself and tells the form each one.
  const [on, setOn] = useState<readonly V[]>(value);
  const [shut, setShut] = useState<ReadonlySet<V>>(() => new Set(options.filter((o) => !o.parts?.some((p) => value.includes(p.value))).map((o) => o.value)));
  const [query, setQuery] = useState('');
  const count = options.reduce((n, o) => n + 1 + (o.parts?.length ?? 0), 0);
  const words = query.trim().toLowerCase();
  const found = (o: { label: string }) => o.label.toLowerCase().includes(words);

  const toggle = (o: { value: V }, whole: Choice<V> | null) => {
    const drop = new Set<V>([o.value, ...(whole ? [whole.value] : (options.find((x) => x.value === o.value)?.parts ?? []).map((p) => p.value))]);
    const next = on.includes(o.value) ? on.filter((v) => v !== o.value) : [...on.filter((v) => !drop.has(v)), o.value];
    setOn(next);
    onChange([...next]);
  };
  const fold = (v: V) => setShut((s) => (s.has(v) ? new Set([...s].filter((x) => x !== v)) : new Set([...s, v])));

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker={kicker} title={title} aside={<GhostButton label="Done" tone="accent" solid onPress={close} />} />
      {count > SEARCH_FROM ? <SearchField value={query} onChangeText={setQuery} placeholder="Search" accessibilityLabel={`Search ${title.toLowerCase()}`} /> : null}
      <View>
        {options.map((o) => {
          const parts = (o.parts ?? []).filter((p) => (words ? found(o) || found(p) : !shut.has(o.value)));
          if (words && !found(o) && !parts.length) return null;
          return (
            <View key={o.value}>
              <Tick
                label={o.label}
                on={on.includes(o.value)}
                onPress={() => toggle(o, null)}
                end={
                  o.parts?.length && !words ? (
                    <IconButton glyph={shut.has(o.value) ? 'chevron.forward' : 'chevron.down'} accessibilityLabel={shut.has(o.value) ? `Show the parts of ${o.label}` : `Hide the parts of ${o.label}`} onPress={() => fold(o.value)} />
                  ) : null
                }
              />
              {parts.map((p) => (
                <Tick key={p.value} label={p.label} inside on={on.includes(p.value)} onPress={() => toggle(p, o)} />
              ))}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Tick({ label, on, inside, onPress, end }: { label: string; on: boolean; /** A part, under its whole. */ inside?: boolean; onPress: () => void; end?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: on }}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: inside ? 44 : rowHeight(t), paddingLeft: inside ? t.space.xl : 0, opacity: pressed ? t.effects.held : 1 })}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: t.radius.sm,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: on ? 0 : t.effects.stroke,
            borderColor: t.colors.line,
            backgroundColor: on ? t.colors.accent : 'transparent',
          }}
        >
          {on ? <Glyph name="check" size={16} color={t.colors.onAccent} /> : null}
        </View>
        <Body tone={inside && !on ? 'muted' : 'ink'} weight={on ? '700' : '500'} style={{ flex: 1 }}>{label}</Body>
      </Pressable>
      {end}
    </View>
  );
}
