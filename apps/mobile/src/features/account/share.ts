/**
 * Hands the data export to the share sheet (expo-sharing): the zip is written to the app's cache as it
 * is made (one table or photo held at a time) and offered as one file; body photos the phone has no copy of are downloaded from the private bucket.
 */
import RNBlobUtil from 'react-native-blob-util';
import * as Sharing from 'expo-sharing';
import { decode, encode } from 'base64-arraybuffer';
import { supabase } from '../../auth/supabase';
import type { Engine } from '../../data/engine';
import { ZipWriter } from '../../lib/zip';
import { ExportNotReady, readyForExport, writeExport } from './export';

const PHOTO_BUCKET = 'body-photos';
/**
 * How long a photo's download link works, in seconds: it is fetched once, at once (one photo at a
 * time), so a minute covers a slow connection while a leaked link soon stops working.
 */
const PHOTO_LINK_S = 60;

async function downloadPhoto(path: string): Promise<Uint8Array | null> {
  try {
    const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, PHOTO_LINK_S);
    if (error || !data) return null;
    const res = await RNBlobUtil.fetch('GET', data.signedUrl);
    return res.info().status === 200 ? new Uint8Array(decode(await res.base64())) : null;
  } catch {
    return null;
  }
}

/** Makes the export and opens the share sheet. The zip is written to its file as each table and photo is added. Resolves with how many photos couldn't be included. */
export async function shareExport(engine: Engine): Promise<{ missingPhotos: number }> {
  if (!(await Sharing.isAvailableAsync())) throw new ExportNotReady("This phone can't share files.");
  await readyForExport(engine);
  const dir = RNBlobUtil.fs.dirs.CacheDir;
  // An earlier export's file goes now (the app that took it may read it after the share sheet closes).
  for (const f of await RNBlobUtil.fs.ls(dir).catch(() => [] as string[])) if (/^swole-data-.*\.zip$/.test(f)) await RNBlobUtil.fs.unlink(`${dir}/${f}`).catch(() => {});
  const path = `${dir}/swole-data-${new Date().toISOString().slice(0, 10)}.zip`;
  await RNBlobUtil.fs.createFile(path, '', 'utf8');
  const file = await RNBlobUtil.fs.writeStream(path, 'base64', false);
  let missingPhotos: number;
  try {
    const zip = new ZipWriter({ write: async (chunk) => void (await file.write(encode(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer))) });
    ({ missingPhotos } = await writeExport(engine, downloadPhoto, zip));
    await zip.finish();
  } finally {
    await file.close();
  }
  await Sharing.shareAsync(`file://${path}`, { mimeType: 'application/zip', UTI: 'public.zip-archive', dialogTitle: 'Your Swole data' });
  return { missingPhotos };
}
