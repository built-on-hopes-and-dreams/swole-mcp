/**
 * The food pack in the app (ADR 0053, lifestyle O-3: bundled in the APK, one path, offline from
 * install): `npm run foods:build` writes assets/foods/food-pack.db, Metro bundles it as an asset, and
 * expo-asset gives it a file path on the device (it copies it out of the APK once). The catalogue
 * copies its rows the first time it is made (prepareCatalog); after that it is not read again.
 */
import { Asset } from 'expo-asset';

let path: string | null = null;

/** Makes the pack's file available; resolves once it can be attached. Called before any user's data opens. */
export async function loadFoodPack(): Promise<void> {
  if (path) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../assets/foods/food-pack.db') as number);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('The food pack has no file on this device');
  path = decodeURIComponent(asset.localUri.replace(/^file:\/\//, ''));
}

/** The pack's file path (loadFoodPack has resolved). */
export function foodPackPath(): string {
  if (!path) throw new Error('The food pack is not loaded yet (loadFoodPack)');
  return path;
}

/** Whether loadFoodPack has resolved (the signed-in area waits for it). */
export const foodPackLoaded = (): boolean => path !== null;
