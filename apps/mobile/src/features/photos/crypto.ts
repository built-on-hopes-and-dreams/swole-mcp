/**
 * Progress photos are encrypted on the phone before they leave it (lifestyle O-6 (b), the owner's
 * answer): AES-256-GCM with a key per user that lives in the phone's secure storage and nowhere on our
 * server, so Swole cannot see the photos (and losing the key and its recovery phrase loses them). The
 * cipher is @noble/ciphers (audited, pure JS, no native module). RN-free.
 *
 * A sealed photo is: version (1 byte) ‖ nonce (12 random bytes) ‖ ciphertext ‖ tag (16 bytes). The
 * associated data is the photo's storage path (`<owner>/<id>.jpg`), so a sealed photo opens only as
 * the photo it was sealed as: swapping two objects in the bucket fails to open.
 */
import { ecb, gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';

/** body_photos.cipher: every photo is sealed this way; there is no plain path (baseline CHECK). */
export const PHOTO_CIPHER = 'aes-256-gcm';
const VERSION = 1;
const NONCE_BYTES = 12;
export const KEY_BYTES = 32;

/** A new photo key from the platform's secure random source (expo-crypto's getRandomValues on the phone). */
export const newPhotoKey = (): Uint8Array => randomBytes(KEY_BYTES);

/**
 * The key's id stored with each photo (body_photos.key_id): its key check value, the first 8 bytes
 * of AES-256-ECB(key, 16 zero bytes), in hex. It names the key without revealing it, so a phone can
 * tell whether the key it holds (or a phrase typed in) is the one a photo was sealed with.
 */
export function keyIdOf(key: Uint8Array): string {
  if (key.length !== KEY_BYTES) throw new Error('A photo key is 32 bytes');
  return bytesToHex(ecb(key, { disablePadding: true }).encrypt(new Uint8Array(16)).subarray(0, 8));
}

/** The associated data of a photo: its storage path. */
export const photoAad = (owner: string, photoId: string) => utf8ToBytes(`${owner}/${photoId}.jpg`);

/** Seals a photo's bytes (a JPEG with its metadata stripped) for storage and upload. */
export function sealPhoto(key: Uint8Array, aad: Uint8Array, plain: Uint8Array): Uint8Array {
  const nonce = randomBytes(NONCE_BYTES);
  const sealed = gcm(key, nonce, aad).encrypt(plain);
  const out = new Uint8Array(1 + NONCE_BYTES + sealed.length);
  out[0] = VERSION;
  out.set(nonce, 1);
  out.set(sealed, 1 + NONCE_BYTES);
  return out;
}

/** Opens a sealed photo; throws when the key, the path or a single byte doesn't match. */
export function openPhoto(key: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array {
  if (sealed[0] !== VERSION) throw new Error('Not a sealed Swole photo');
  const nonce = sealed.subarray(1, 1 + NONCE_BYTES);
  return gcm(key, nonce, aad).decrypt(sealed.subarray(1 + NONCE_BYTES));
}
