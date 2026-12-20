import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import RNBlobUtil from 'react-native-blob-util';
import { parseLabel } from '@swole/shared';
import { LabelText } from '../../../../../modules/label-text';
import { guarded } from '../../../../features/diet/actions';
import { foodDraft, labelToDraft } from '../../../../features/diet/foodDraft';
import { labelRows } from '../../../../features/diet/labelRows';
import { ownFoodByBarcode } from '../../../../features/diet/lists';
import { lookupBarcode } from '../../../../features/diet/openFoodFacts';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';

type Mode = { kind: 'barcode' } | { kind: 'looking'; barcode: string } | { kind: 'label'; barcode: string | null; why: string | null } | { kind: 'reading' };

/**
 * Scan (lifestyle 2.10, D-4): the camera with a barcode frame. A barcode finds the user's own food
 * first, then Open Food Facts (online; saved as the user's own food with its attribution) and opens
 * the portion sheet. Unknown, or offline: "Photograph the label", read on the phone (ML Kit, bundled
 * model) into a new food with each value read highlighted. The photo is deleted once read.
 */
export default function Scan() {
  const t = useTheme();
  const { engine } = useUserScope();
  const [permission, ask] = useCameraPermissions();
  const [mode, setMode] = useState<Mode>({ kind: 'barcode' });
  const camera = useRef<CameraView>(null);
  const scanned = useRef(false);

  const onBarcode = async (barcode: string) => {
    if (scanned.current) return;
    scanned.current = true;
    const own = ownFoodByBarcode(engine.sql, engine.owner, barcode);
    if (own) return router.replace({ pathname: '/diet/portion', params: { food: own, origin: 'barcode' } });
    setMode({ kind: 'looking', barcode });
    const found = await lookupBarcode(barcode, Constants.expoConfig?.version ?? '0');
    if (found.kind === 'found') {
      const d = found.draft;
      const r = await guarded(() => engine.run('create_food', { kind: 'food', name: d.name, brand: d.brand, barcode, basis: d.basis, values: d.values, portions: d.portions, source: 'off', sourceRef: barcode }));
      if (r) return router.replace({ pathname: '/diet/portion', params: { food: (r.output as { food: { id: string } }).food.id, origin: 'barcode' } });
      return setMode({ kind: 'label', barcode, why: null });
    }
    setMode({
      kind: 'label',
      barcode,
      why: found.kind === 'offline' ? "Couldn't reach Open Food Facts." : found.kind === 'no_energy' ? 'Open Food Facts has this product without its energy.' : "This barcode isn't known yet.",
    });
  };

  const photograph = async (barcode: string | null) => {
    const pic = await camera.current?.takePictureAsync({ quality: 1 });
    if (!pic) return;
    setMode({ kind: 'reading' });
    try {
      const lines = await LabelText.recognize(pic.uri);
      foodDraft.setState({ draft: labelToDraft(parseLabel(labelRows(lines)), barcode) });
      router.replace({ pathname: '/diet/food', params: { draft: '1' } });
    } catch (e) {
      setMode({ kind: 'label', barcode, why: `Couldn't read the photo${e instanceof Error ? `: ${e.message}` : ''}. Try again in better light.` });
    } finally {
      // The photo is not kept (2.5 Label).
      await RNBlobUtil.fs.unlink(pic.uri.replace(/^file:\/\//, '')).catch(() => {});
    }
  };

  const label = mode.kind === 'label' ? mode : null;
  return (
    <Screen>
      <PageHeader eyebrow="Log food" title={label ? 'Label' : 'Scan'} sub={label ? 'Photograph the nutrition table, straight on.' : 'Point the camera at the barcode.'} />
      {!permission ? null : !permission.granted ? (
        <View style={{ gap: t.space.md }}>
          <Body>Swole needs the camera to read barcodes and labels. Nothing is recorded; a label photo is deleted once read.</Body>
          {permission.canAskAgain ? <GhostButton label="Allow camera" tone="accent" solid onPress={() => void ask()} /> : <Body tone="muted">Turn the camera on for Swole in your phone's settings.</Body>}
        </View>
      ) : (
        <View style={{ gap: t.space.md }}>
          <View style={{ aspectRatio: 3 / 4, borderRadius: t.radius.md, overflow: 'hidden', borderWidth: t.effects.stroke, borderColor: t.colors.accent }}>
            <CameraView
              ref={camera}
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
              onBarcodeScanned={mode.kind === 'barcode' ? ({ data }) => void onBarcode(data) : undefined}
            />
          </View>
          {mode.kind === 'looking' ? <Label>{`Looking up ${mode.barcode}…`}</Label> : null}
          {mode.kind === 'reading' ? <Label>Reading the label…</Label> : null}
          {label?.why ? <Body>{label.why}</Body> : null}
          {label ? (
            <PrimaryButton label="Photograph the label" onPress={() => void photograph(label.barcode)} />
          ) : mode.kind === 'barcode' ? (
            <GhostButton label="No barcode: photograph the label" onPress={() => setMode({ kind: 'label', barcode: null, why: null })} />
          ) : null}
          <Label>Barcode results come from Open Food Facts (ODbL) and are saved as your own food.</Label>
        </View>
      )}
    </Screen>
  );
}
