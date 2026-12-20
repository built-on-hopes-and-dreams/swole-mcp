/**
 * The recovery phrase of the photo key (lifestyle O-6 (b): "backed up with a recovery phrase the user
 * saves"): the 256-bit key and an 8-bit check as 24 words of the BIP-39 English list (11 bits a word).
 * The check is the first byte of the key's check value (crypto.ts keyIdOf), so a mistyped word is
 * caught before the key is used; it is not BIP-39's SHA-256 checksum, so the phrase is Swole's own
 * and no wallet will read it. Words can be typed by their first four letters (unique in the list).
 */
import { hexToBytes } from '@noble/ciphers/utils.js';
import { KEY_BYTES, keyIdOf } from './crypto';
import { WORDS } from './wordlist';

export const PHRASE_WORDS = 24;
const BITS = 11;

function checkByte(key: Uint8Array): number {
  return hexToBytes(keyIdOf(key))[0]!;
}

/** The key as 24 words. */
export function phraseOf(key: Uint8Array): string[] {
  if (key.length !== KEY_BYTES) throw new Error('A photo key is 32 bytes');
  const bytes = new Uint8Array(KEY_BYTES + 1);
  bytes.set(key);
  bytes[KEY_BYTES] = checkByte(key);
  const words: string[] = [];
  let acc = 0;
  let n = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    n += 8;
    while (n >= BITS) {
      n -= BITS;
      words.push(WORDS[(acc >> n) & 0x7ff]!);
      acc &= (1 << n) - 1;
    }
  }
  return words;
}

const BY_PREFIX = new Map(WORDS.map((w, i) => [w.slice(0, 4), i]));

export type PhraseResult = { ok: true; key: Uint8Array } | { ok: false; reason: string };

/** The key from a typed phrase (any case and spacing; each word whole or its first four letters). */
export function keyOfPhrase(text: string): PhraseResult {
  const typed = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (typed.length !== PHRASE_WORDS) return { ok: false, reason: `The phrase has ${PHRASE_WORDS} words; this has ${typed.length}.` };
  const idx: number[] = [];
  for (const [i, w] of typed.entries()) {
    const at = BY_PREFIX.get(w.slice(0, 4));
    const word = at === undefined ? null : WORDS[at]!;
    // The whole word, or its first four letters (or more of it).
    if (at === undefined || !word!.startsWith(w) || (w.length < 4 && w !== word)) return { ok: false, reason: `Word ${i + 1} ("${w}") isn't one of the phrase's words.` };
    idx.push(at);
  }
  const bytes = new Uint8Array(KEY_BYTES + 1);
  let acc = 0;
  let n = 0;
  let k = 0;
  for (const i of idx) {
    acc = (acc << BITS) | i;
    n += BITS;
    while (n >= 8) {
      n -= 8;
      bytes[k++] = (acc >> n) & 0xff;
      acc &= (1 << n) - 1;
    }
  }
  const key = bytes.slice(0, KEY_BYTES);
  if (bytes[KEY_BYTES] !== checkByte(key)) return { ok: false, reason: 'One of the words is wrong: the phrase does not check out.' };
  return { ok: true, key };
}
