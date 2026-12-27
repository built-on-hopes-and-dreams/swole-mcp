/**
 * Hands the data export to the share sheet (expo-sharing): the zip is written to the app's cache as it
 * is made (one table or photo held at a time) and offered as one file; body photos are opened with
 * the user's photo key (features/photos), downloaded first when the phone has no copy.
 */
import RNBlobUtil from 'react-native-blob-util';
import * as Sharing from 'expo-sharing';
import { encode } from 'base64-arraybuffer';
import type { Engine } from '../../data/engine';
import { ZipWriter } from '../../lib/zip';
import { heldPhotoIds } from '../photos/deletes';
import { mediaBytes } from '../media/service';
import { photoForExport, photoQueue } from '../photos/service';
import { ExportNotReady, readyForExport, writeExport } from './export';

/** Makes the export and opens the share sheet. The zip is written to its file as each table and photo is added. Resolves with how many photos couldn't be included. */
export async function shareExport(engine: Engine): Promise<{ missingPhotos: number }> {
  if (!(await Sharing.isAvailableAsync())) throw new ExportNotReady("This phone can't share files.");
  await readyForExport(engine, photoQueue(engine), () => heldPhotoIds(engine.drafts));
  const dir = RNBlobUtil.fs.dirs.CacheDir;
  // An earlier export's file goes now (the app that took it may read it after the share sheet closes).
  for (const f of await RNBlobUtil.fs.ls(dir).catch(() => [] as string[])) if (/^swole-data-.*\.zip$/.test(f)) await RNBlobUtil.fs.unlink(`${dir}/${f}`).catch(() => {});
  const path = `${dir}/swole-data-${new Date().toISOString().slice(0, 10)}.zip`;
  await RNBlobUtil.fs.createFile(path, '', 'utf8');
  const file = await RNBlobUtil.fs.writeStream(path, 'base64', false);
  let missingPhotos: number;
  try {
    const zip = new ZipWriter({ write: async (chunk) => void (await file.write(encode(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer))) });
    ({ missingPhotos } = await writeExport(engine, (p) => photoForExport(engine.owner, p), zip, heldPhotoIds(engine.drafts), (m) => mediaBytes(engine.owner, m)));
    await zip.finish();
  } finally {
    await file.close();
  }
  await Sharing.shareAsync(`file://${path}`, { mimeType: 'application/zip', UTI: 'public.zip-archive', dialogTitle: 'Your Swole data' });
  return { missingPhotos };
}
