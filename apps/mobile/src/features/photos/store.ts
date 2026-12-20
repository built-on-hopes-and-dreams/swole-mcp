/**
 * Keeping and reading progress photos (lifestyle B-4, 2.4, O-6 (b)). A new photo is stripped of every
 * metadata segment, sealed with the user's key and written to the app's private files, then queued
 * for upload: no plain byte is ever written to disk or handed to the network. Reading opens the local
 * sealed copy, else downloads the sealed object and keeps it; a photo sealed with a key this phone
 * doesn't hold reads as locked until the recovery phrase is entered. RN-free.
 */
import { photoAad, openPhoto, sealPhoto } from './crypto';
import { hasMetadata, stripJpegMetadata } from './jpeg';
import type { PhotoFiles, PhotoQueue, UploadItem } from './queue';

export interface PhotoKey {
  key: Uint8Array;
  keyId: string;
}

/** Seals a just-taken photo and queues it. `jpeg` is already re-encoded at its final size. */
export async function keepPhoto(o: {
  owner: string;
  item: Omit<UploadItem, 'uploadUrl' | 'attempts' | 'keyId'>;
  jpeg: Uint8Array;
  key: PhotoKey;
  files: PhotoFiles;
  queue: PhotoQueue;
}): Promise<void> {
  const clean = stripJpegMetadata(o.jpeg);
  if (hasMetadata(clean)) throw new Error('The photo still holds metadata');
  const sealed = sealPhoto(o.key.key, photoAad(o.owner, o.item.photoId), clean);
  await o.files.write(o.item.photoId, sealed);
  o.queue.add({ ...o.item, keyId: o.key.keyId });
}

export type PhotoRead = { kind: 'ok'; jpeg: Uint8Array } | { kind: 'locked' } | { kind: 'missing' };

/** A photo's JPEG bytes, opened in memory only. */
export async function readPhoto(o: {
  owner: string;
  photoId: string;
  keyId: string;
  key: PhotoKey | null;
  files: PhotoFiles;
  download: () => Promise<Uint8Array | null>;
}): Promise<PhotoRead> {
  if (!o.key || o.key.keyId !== o.keyId) return { kind: 'locked' };
  let sealed = await o.files.read(o.photoId);
  if (!sealed) {
    sealed = await o.download();
    if (!sealed) return { kind: 'missing' };
    await o.files.write(o.photoId, sealed);
  }
  return { kind: 'ok', jpeg: openPhoto(o.key.key, photoAad(o.owner, o.photoId), sealed) };
}
