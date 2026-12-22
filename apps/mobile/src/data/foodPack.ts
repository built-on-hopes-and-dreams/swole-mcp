/**
 * The food pack in the app (ADR 0053, lifestyle O-3: bundled in the APK, one path, offline from
 * install): `npm run foods:build` writes assets/foods/food-pack.db, Metro bundles it as an asset, and
 * expo-asset gives it a file path on the device (it copies it out of the APK once). The device
 * catalogue copies its rows when it is made (data/deviceCatalog.ts, ADR 0058), the only time the pack
 * is read; a made catalogue never asks for it.
 */
import { Asset } from 'expo-asset';

/** The pack's file on this device, made available first (the catalogue attaches it). */
export async function loadFoodPack(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../assets/foods/food-pack.db') as number);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('The food pack has no file on this device');
  return decodeURIComponent(asset.localUri.replace(/^file:\/\//, ''));
}
