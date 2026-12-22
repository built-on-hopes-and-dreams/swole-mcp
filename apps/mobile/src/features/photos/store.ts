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

/**
 * Removes this phone's sealed copies of photos that are gone (deleted on another phone, or refused):
 * every file `keep` doesn't name (a recorded photo, one on the upload queue, one whose delete is held).
 */
export async function sweepPhotoFiles(files: PhotoFiles, keep: (photoId: string) => boolean): Promise<number> {
  let n = 0;
  for (const id of await files.list())
    if (!keep(id)) {
      await files.remove(id);
      n++;
    }
  return n;
}

/**
 * What a phone with or without a photo key may do, by the key the account names (set_photo_key): a
 * phone with none sets one up only while the account has none, else it restores the account's key
 * from its phrase. A phone with a key opens photos only once its mirror shows the account naming that
 * key (`waiting` until the pull brings it: a photo recorded before would be refused here).
 */
export function photoKeyStep(phoneKeyId: string | null, accountKeyId: string | null): 'set_up' | 'restore' | 'waiting' | 'open' {
  if (!phoneKeyId) return accountKeyId ? 'restore' : 'set_up';
  if (!accountKeyId) return 'waiting';
  return accountKeyId === phoneKeyId ? 'open' : 'restore';
}
