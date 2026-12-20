/**
 * Strips every metadata segment from a JPEG (lifestyle 2.4: "all EXIF removed (no location, no
 * device)"): APP1…APP15 (EXIF, XMP, ICC profiles, maker notes) and comments go; the image data and
 * the segments a decoder needs (APP0/JFIF, quantisation and Huffman tables, frame and scan headers,
 * restart intervals) stay. The phone re-encodes every photo before this (expo-image-manipulator), and
 * this pass makes "no metadata" a checked property of the bytes rather than an assumption about the
 * encoder. RN-free.
 */

const SOI = 0xd8;
const SOS = 0xda;
const EOI = 0xd9;
const COM = 0xfe;
const isApp = (m: number) => m >= 0xe0 && m <= 0xef;
/** APP0 (JFIF) is kept: it holds only the pixel density and version. */
const dropped = (m: number) => (isApp(m) && m !== 0xe0) || m === COM;

export class NotAJpeg extends Error {}

/** The JPEG without metadata segments. Throws NotAJpeg when the bytes aren't a baseline JPEG stream. */
export function stripJpegMetadata(jpeg: Uint8Array): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== SOI) throw new NotAJpeg('Not a JPEG');
  const parts: Uint8Array[] = [jpeg.subarray(0, 2)];
  let i = 2;
  while (i < jpeg.length) {
    if (jpeg[i] !== 0xff) throw new NotAJpeg(`No marker at ${i}`);
    const marker = jpeg[i + 1]!;
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    if (marker === EOI) {
      parts.push(jpeg.subarray(i, i + 2));
      break;
    }
    if (marker >= 0xd0 && marker <= 0xd7) throw new NotAJpeg('Restart marker outside the scan');
    const len = (jpeg[i + 2]! << 8) | jpeg[i + 3]!;
    const end = i + 2 + len;
    if (len < 2 || end > jpeg.length) throw new NotAJpeg('Segment runs past the end');
    if (marker === SOS) {
      // The scan and everything after it (entropy-coded data, more scans, EOI) carry no metadata.
      parts.push(jpeg.subarray(i));
      break;
    }
    if (!dropped(marker)) parts.push(jpeg.subarray(i, end));
    i = end;
  }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** The markers of a JPEG's header segments, up to its first scan (tests; a check before sealing). */
export function headerMarkers(jpeg: Uint8Array): number[] {
  const out: number[] = [];
  let i = 2;
  while (i + 3 < jpeg.length && jpeg[i] === 0xff) {
    const m = jpeg[i + 1]!;
    out.push(m);
    if (m === SOS || m === EOI) break;
    i += 2 + ((jpeg[i + 2]! << 8) | jpeg[i + 3]!);
  }
  return out;
}

/** Whether a JPEG still holds any metadata segment. */
export const hasMetadata = (jpeg: Uint8Array) => headerMarkers(jpeg).some(dropped);
