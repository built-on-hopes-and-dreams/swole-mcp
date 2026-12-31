import { router } from 'expo-router';
import { useRef } from 'react';
import { Pressable, View } from 'react-native';
import { useStore } from 'zustand';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { useDialog } from '../../ui/dialog/DialogHost';
import { IconButton } from '../../ui/IconButton';
import { useKeyboardsGone } from '../../ui/keyboard/useKeyboardsGone';
import { controlHeight, rowHeight } from '../../ui/nest';
import { PageList } from '../../ui/PageList';
import { SheetTitle } from '../../ui/SheetTitle';
import { snackbar } from '../../ui/snackbar/snackbar';
import { Body, Label } from '../../ui/Text';
import { useUserScope } from '../../user/UserScope';
import { guarded, undoChange } from './actions';
import { atLeast, energyText, grams, type DietUnits } from './format';
import { logTray, tray, type TrayItem } from './tray';

/** With more than this many the sheet stands at its full height and scrolls. */
const FITS = 6;
const foods = (n: number) => `${n} ${n === 1 ? 'food' : 'foods'}`;

/** What foods come to: "at least" where one lists no value, and no zero where none does (principle 3). */
function sum(items: readonly TrayItem[], units: DietUnits, hide: boolean): { energy: string | null; protein: string } {
  const total = (value: (i: TrayItem) => number | null, text: (v: number) => string, none: string) => {
    const known = items.map(value).filter((v) => v != null);
    return known.length ? atLeast(text(known.reduce((a, v) => a + v, 0)), items.length - known.length) : none;
  };
  return {
    energy: hide ? null : total((i) => i.energyJ, (v) => energyText(v, units.energy, false), 'energy not listed'),
    protein: total((i) => i.proteinG, (v) => `${grams(v)} protein`, 'protein not listed'),
  };
}

/**
 * The multi-add tray (lifestyle 2.10), the `dock` of Log food: one line of one height however many foods wait (ADR 0104).
 * A lone food is named, with a cross beside it; more are counted, and a tap opens them to look at or take out. The button
 * says which meal they go to, and logs them all as one change, with Undo.
 */
export function TrayBar({ slot, at, units, hide }: { slot: { id: string; name: string } | null; at: () => string; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  const dialog = useDialog();
  const keyboardsGone = useKeyboardsGone();
  const { engine } = useUserScope();
  const items = useStore(tray, (s) => s.items);
  const only = items.length === 1 ? items[0]! : null;
  const { energy, protein } = sum(items, units, hide);
  // One log at a time: a second tap before the first is written would log everything twice.
  const busy = useRef(false);
  const log = async () => {
    const list = tray.getState().items;
    if (!slot || busy.current || !list.length) return;
    busy.current = true;
    const rs = await guarded(() => logTray(engine, list, at(), slot.id)).finally(() => (busy.current = false));
    if (!rs) return;
    // What was picked meanwhile stays.
    for (const i of list) tray.remove(i.key);
    const id = rs.find((r) => r.changeId)?.changeId;
    if (id) snackbar.show({ message: `Logged ${foods(list.length)}`, undo: () => undoChange(engine, id) });
    router.back();
  };
  const look = async () => {
    await keyboardsGone();
    const n = tray.getState().items.length;
    if (!n) return;
    // As the sheet opens (its height), whatever is taken out meanwhile.
    const long = n > FITS;
    dialog.sheet((close) => <PickedFoods long={long} meal={slot?.name ?? null} units={units} hide={hide} close={close} />, { fills: long });
  };
  const title = only ? only.name : foods(items.length);
  const detail = energy ?? protein;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      <Pressable
        onPress={() => void look()}
        accessibilityRole="button"
        accessibilityLabel={[title, only?.text, energy, protein].filter(Boolean).join(', ')}
        accessibilityHint="Shows what you picked"
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: controlHeight(t), opacity: pressed ? t.effects.held : 1 })}
      >
        <View style={{ flex: 1 }}>
          <Body weight="700" numberOfLines={1}>{title}</Body>
          <Label numberOfLines={1}>{detail}</Label>
        </View>
        {only ? null : (
          <View style={{ transform: [{ rotate: '180deg' }] }}>
            <Glyph name="chevron.down" size={t.type.kickerGlyph} color={t.colors.inkMuted} />
          </View>
        )}
      </Pressable>
      {only ? <IconButton glyph="close" accessibilityLabel={`Remove ${only.name}`} onPress={() => tray.remove(only.key)} /> : null}
      </View>
      <GhostButton solid tone="accent" label={slot ? `Log to ${slot.name}` : 'Log'} disabled={!slot} style={{ flex: 1 }} onPress={() => void log()} />
    </View>
  );
}

/** What waits in the tray, each with its amount and a cross. The last one taken out closes it. */
function PickedFoods({ long, meal, units, hide, close }: { long: boolean; meal: string | null; units: DietUnits; hide: boolean; close: (after?: () => void) => void }) {
  const t = useTheme();
  const items = useStore(tray, (s) => s.items);
  const { energy, protein } = sum(items, units, hide);
  const row = (i: TrayItem) => (
    <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: rowHeight(t), paddingVertical: t.space.xs }}>
      <View style={{ flex: 1, gap: t.space.xxs }}>
        <Body weight="500" numberOfLines={2}>{i.name}</Body>
        <Label>{[i.text, sum([i], units, hide).energy].filter(Boolean).join(' · ')}</Label>
      </View>
      <IconButton
        glyph="close"
        accessibilityLabel={`Remove ${i.name}, ${i.text}`}
        // The last one leaves with the sheet, so it never stands there empty.
        onPress={() => (items.length === 1 ? close(() => tray.remove(i.key)) : tray.remove(i.key))}
      />
    </View>
  );
  return (
    <View style={{ gap: t.space.md, flex: long ? 1 : undefined }}>
      <View style={{ gap: t.space.xs }}>
        <SheetTitle kicker={meal ?? 'Food'} title={foods(items.length)} />
        <Label>{[energy, protein].filter(Boolean).join(' · ')}</Label>
      </View>
      {long ? <PageList style={{ flex: 1 }} data={items} keyExtractor={(i) => i.key} renderItem={({ item }) => row(item)} /> : <View>{items.map(row)}</View>}
    </View>
  );
}
