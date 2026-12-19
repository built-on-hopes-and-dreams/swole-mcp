import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as nodeCrc32 } from 'node:zlib';
import { ZipWriter, crc32, utf8 } from './zip';

/** Reads a stored zip back through its central directory, as an unzip tool does. */
function unzip(z: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const end = z.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nameLen));
    assert.equal(v.getUint32(local, true), 0x04034b50);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = z.subarray(start, start + size);
    assert.equal(nodeCrc32(data), crc, name);
    out.set(name, data);
    p += 46 + nameLen;
  }
  return out;
}

test('crc32 matches zlib', () => {
  for (const s of ['', 'a', 'The quick brown fox jumps over the lazy dog', 'Ünïcødé ✓']) assert.equal(crc32(utf8(s)), nodeCrc32(utf8(s)));
});

test('a stored zip written entry by entry reads back: names (UTF-8 too), bytes, CRCs, an empty file', async () => {
  const files = [
    { name: 'workouts.csv', data: utf8('id,name\r\n1,Push\r\n') },
    { name: 'body-photos/ä.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]) },
    { name: 'empty.csv', data: new Uint8Array() },
  ];
  const chunks: Uint8Array[] = [];
  const zip = new ZipWriter({ write: async (c) => void chunks.push(c.slice()) }, new Date(2026, 11, 19, 10, 30, 0));
  for (const f of files) await zip.add(f.name, f.data);
  await zip.finish();
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  chunks.reduce((at, c) => (all.set(c, at), at + c.length), 0);
  const back = unzip(all);
  assert.deepEqual([...back.keys()], files.map((f) => f.name));
  for (const f of files) assert.deepEqual([...back.get(f.name)!], [...f.data]);
});
