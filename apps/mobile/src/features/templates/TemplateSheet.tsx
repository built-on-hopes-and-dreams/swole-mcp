import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { Template } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { useDialog } from '../../ui/dialog/DialogHost';
import { useLiveValue, type Live } from '../../ui/live';
import { useKeyboardsGone } from '../../ui/keyboard/useKeyboardsGone';
import { rowHeight, textPad } from '../../ui/nest';
import { PageList } from '../../ui/PageList';
import { Radio } from '../../ui/Radio';
import { SearchField } from '../../ui/SearchField';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body, Label } from '../../ui/Text';
import { planSummary } from './format';

/** With more than this many they can be searched, and the sheet keeps one height while they are. */
export const SEARCH_FROM = 8;
type Choice = Pick<Template, 'id' | 'name' | 'exercises'>;

export interface PickTemplate {
  kicker: string;
  title: string;
  /** Under the title, and in its place all the while (the days it is for). */
  head?: ReactNode;
  /** As they are now: one deleted while the sheet is open can't be picked. */
  templates: Live<readonly Choice[]>;
  /** The one it is now: its id, null for `none`, undefined when there is no one answer. */
  picked?: string | null;
  /** A choice for no template, before them all. */
  none?: string;
  onPick: (id: string | null) => void;
}

/** Opens the user's templates to pick one: the only way a form asks for a template, so a form never grows with how many there are. `render` gets `close`. */
export function useTemplateSheet() {
  const dialog = useDialog();
  const keyboardsGone = useKeyboardsGone();
  return async (count: number, render: (close: () => void) => ReactNode) => {
    await keyboardsGone();
    dialog.sheet((close) => render(() => close()), { fills: count > SEARCH_FROM });
  };
}

export function TemplateSheet({ kicker, title, head, templates: live, picked, none, onPick }: PickTemplate) {
  const t = useTheme();
  const templates = useLiveValue(live);
  // As the sheet opened (its height), whatever comes or goes meanwhile.
  const [long] = useState(templates.length > SEARCH_FROM);
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = templates.filter((x) => words.every((w) => x.name.toLowerCase().includes(w)));
  const row = (x: Choice) => <Row key={x.id} label={x.name} detail={planSummary(x.exercises)} on={picked === x.id} onPress={() => onPick(x.id)} />;
  const rest = none !== undefined && !words.length ? <Row label={none} on={picked === null} onPress={() => onPick(null)} /> : undefined;
  return (
    <View style={{ gap: t.space.md, flex: long ? 1 : undefined }}>
      <SheetTitle kicker={kicker} title={title} />
      {/* While something is searched its results need the room over the keyboard; the title still says the days. */}
      {words.length ? null : head}
      {long ? <SearchField value={query} onChangeText={setQuery} placeholder="Search" accessibilityLabel="Search templates" /> : null}
      {long ? (
        <PageList
          style={{ flex: 1 }}
          of={words.join(' ')}
          data={found}
          keyExtractor={(x) => x.id}
          renderItem={({ item }) => row(item)}
          ListHeaderComponent={rest}
          ListEmptyComponent={<Body tone="muted" style={{ paddingVertical: textPad(t) }}>No template by that name</Body>}
          extraData={picked}
        />
      ) : (
        <View>
          {rest}
          {templates.map(row)}
        </View>
      )}
    </View>
  );
}

function Row({ label, detail, on, onPress }: { label: string; detail?: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={[label, detail].filter(Boolean).join(', ')}
      accessibilityState={{ checked: on }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: rowHeight(t), paddingVertical: t.space.sm, opacity: pressed ? t.effects.held : 1 })}
    >
      <View style={{ flex: 1, gap: t.space.xxs }}>
        <Body weight={on ? '700' : '500'} numberOfLines={2}>{label}</Body>
        {detail ? <Label numberOfLines={1}>{detail}</Label> : null}
      </View>
      <Radio on={on} />
    </Pressable>
  );
}
