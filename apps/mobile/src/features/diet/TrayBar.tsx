import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useStore } from 'zustand';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { PrimaryButton } from '../../ui/Button';
import { Label } from '../../ui/Text';
import { snackbar } from '../../ui/snackbar/snackbar';
import { useUserScope } from '../../user/UserScope';
import { guarded, undoChange } from './actions';
import { energyText, grams, type DietUnits } from './format';
import { logTray, tray } from './tray';

/**
 * The multi-add tray (lifestyle 2.10): what waits to be logged, each removable, and one button that
 * logs them all in the chosen meal as one change, with Undo. Empty: nothing shows.
 */
export function TrayBar({ slotId, at, units, hide }: { day: string; slotId: string | null; at: () => string; units: DietUnits; hide: boolean }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const items = useStore(tray, (s) => s.items);
  if (!items.length) return null;
  const energy = items.reduce((a, i) => a + (i.energyJ ?? 0), 0);
  const protein = items.reduce((a, i) => a + (i.proteinG ?? 0), 0);
  const unknown = items.some((i) => i.energyJ == null);
  const log = async () => {
    if (!slotId) return;
    const list = tray.getState().items;
    const rs = await guarded(() => logTray(engine, list, at(), slotId));
    if (!rs) return;
    tray.clear();
    const id = rs.find((r) => r.changeId)?.changeId;
    if (id) snackbar.show({ message: `Logged ${list.length} ${list.length === 1 ? 'food' : 'foods'}`, undo: () => undoChange(engine, id) });
    router.back();
  };
  return (
    <View style={{ gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs }}>
        {items.map((i) => (
          <Pressable
            key={i.key}
            onPress={() => tray.remove(i.key)}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${i.name}, ${i.text}`}
            style={{ maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: t.space.xs, paddingVertical: t.space.xs, paddingHorizontal: t.space.sm, borderRadius: t.radius.pill, backgroundColor: t.colors.accentSoft }}
          >
            <Label tone="ink" numberOfLines={1} style={{ flexShrink: 1 }}>{`${i.name} · ${i.text}`}</Label>
            <Glyph name="close" size={t.type.kickerGlyph} color={t.colors.ink} />
          </Pressable>
        ))}
      </View>
      <Label>{`${hide ? '' : `${unknown ? 'at least ' : ''}${energyText(energy, units.energy, false)} · `}${grams(protein)} protein`}</Label>
      <PrimaryButton label={`Add ${items.length}`} disabled={!slotId} onPress={() => void log()} />
    </View>
  );
}
