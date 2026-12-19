/**
 * A zip archive of stored (uncompressed) files, written as it is made: the data export's one file for the share sheet. The
 * format is PKWARE's APPNOTE (local headers, central directory, end record); stored entries need only
 * a CRC-32, so no compression library ships for it. UTF-8 names (general purpose bit 11). RN-free.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/** The DOS time and date a zip entry carries (local time, 2-second steps, from 1980). */
function dosTime(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getFullYear());
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** Where a zip is written, a chunk at a time (a file stream on the phone). */
export interface ZipSink {
  write(chunk: Uint8Array): Promise<void>;
}

/**
 * Writes a zip of stored entries to a sink as they are added: only the entry being added and the
 * central directory's small records are held. Archives over 4 GB or 65,535 entries (zip64) are refused.
 */
export class ZipWriter {
  private readonly sink: ZipSink;
  private readonly time: number;
  private readonly date: number;
  private readonly centrals: Uint8Array[] = [];
  private offset = 0;

  constructor(sink: ZipSink, at = new Date()) {
    this.sink = sink;
    ({ time: this.time, date: this.date } = dosTime(at));
  }

  async add(entryName: string, data: Uint8Array): Promise<void> {
    if (this.centrals.length === 0xffff) throw new Error('Too many files for one zip');
    const name = utf8(entryName);
    const crc = crc32(data);
    const size = data.length;
    if (this.offset + 30 + name.length + size > 0xffffffff) throw new Error('The export is too large for one zip');
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, this.time, true);
    lv.setUint16(12, this.date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, this.time, true);
    cv.setUint16(14, this.date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, this.offset, true);
    central.set(name, 46);
    await this.sink.write(local);
    if (size) await this.sink.write(data);
    this.centrals.push(central);
    this.offset += local.length + size;
  }

  /** Writes the central directory and the end record. */
  async finish(): Promise<void> {
    const centralSize = this.centrals.reduce((n, c) => n + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, this.centrals.length, true);
    ev.setUint16(10, this.centrals.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, this.offset, true);
    for (const c of this.centrals) await this.sink.write(c);
    await this.sink.write(end);
  }
}
