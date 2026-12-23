import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { isMuscleSlug } from '@swole/shared';
import { readBody, type BodyMesh } from './bodyFile';

let loading: Promise<BodyMesh> | null = null;

/** The body, read once per launch (1.5 MB, kept for taps). A read that failed is tried again by the next body. */
export function loadBody(): Promise<BodyMesh> {
  loading ??= (async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const asset = Asset.fromModule(require('../../../assets/body/body.bin') as number);
    await asset.downloadAsync();
    if (!asset.localUri) throw new Error('The body has no file on this device');
    return readBody(await new File(asset.localUri).bytes(), isMuscleSlug);
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}
