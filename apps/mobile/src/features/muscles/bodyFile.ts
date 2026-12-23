/**
 * The 3D body's one file (`assets/body/body.bin`, made by scripts/body/build.mjs): the shape the
 * renderer draws and the shape a tap is tested against are the same bytes, laid out as the graphics
 * chip reads them, so opening it parses nothing: these are views into the file (ADR 0067).
 *
 * Little endian, every section on a 4-byte edge:
 *   u32 magic 'SWBD', u32 version, u32 muscles, u32 vertices, u32 triangles
 *   f32×3 centre and f32 half size: a position p stands for `centre + p / 32767 × half`, in metres
 *   per muscle: u32 first triangle, u32 triangle count, i16×6 box (min xyz, max xyz)
 *   vertices, 12 bytes each: i16×3 position, u8 muscle, u8 openness, i8×3 normal, a spare byte
 *   triangles: u32×3
 *   per PICK_TRIANGLES triangles of each muscle, in order: i16×6 box
 *   the muscles' slugs, newline separated, in the order the numbers above use
 */
export const BODY_MAGIC = 0x44425753;
export const BODY_VERSION = 1;
export const VERTEX_BYTES = 12;
/** Triangles that share one box, so a tap skips most of the body without looking at it. */
export const PICK_TRIANGLES = 32;

export interface BodyMuscle {
  slug: string;
  first: number;
  count: number;
  /** min x, y, z, max x, y, z, in the file's own units. */
  box: Int16Array;
  /** Where its triangle boxes start in `boxes`, counted in boxes. */
  boxAt: number;
}

export interface BodyMesh {
  muscles: readonly BodyMuscle[];
  vertexCount: number;
  triangleCount: number;
  /** Raw vertex bytes, sent to the graphics chip as they are. */
  vertices: Uint8Array;
  /** The same bytes as int16: a vertex's x, y, z are at 6 × its number. */
  positions: Int16Array;
  triangles: Uint32Array;
  boxes: Int16Array;
  half: number;
}

/** The body in `bytes`. Throws on anything that is not this version of the file, or is cut short. */
export function readBody(bytes: Uint8Array<ArrayBuffer>, known: (slug: string) => boolean): BodyMesh {
  // Views need the file to start on a 4-byte edge; a reader may hand over a slice that doesn't.
  const from = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
  const { buffer, byteOffset, byteLength } = from;
  if (byteLength < 36) throw new Error('body file is cut short');
  const head = new DataView(buffer, byteOffset, 36);
  if (head.getUint32(0, true) !== BODY_MAGIC) throw new Error('not a body file');
  if (head.getUint32(4, true) !== BODY_VERSION) throw new Error(`body file version ${head.getUint32(4, true)}, not ${BODY_VERSION}`);
  const muscleCount = head.getUint32(8, true);
  const vertexCount = head.getUint32(12, true);
  const triangleCount = head.getUint32(16, true);
  const half = head.getFloat32(32, true);

  const table = 36;
  const vertexAt = table + muscleCount * 20;
  const triangleAt = vertexAt + vertexCount * VERTEX_BYTES;
  const boxAt = triangleAt + triangleCount * 12;
  if (byteLength < boxAt) throw new Error('body file is cut short');
  const view = new DataView(buffer, byteOffset, byteLength);
  const rows: Omit<BodyMuscle, 'slug'>[] = [];
  let boxes = 0;
  for (let i = 0; i < muscleCount; i++) {
    const at = table + i * 20;
    const count = view.getUint32(at + 4, true);
    rows.push({ first: view.getUint32(at, true), count, box: new Int16Array(buffer, byteOffset + at + 8, 6), boxAt: boxes });
    boxes += Math.ceil(count / PICK_TRIANGLES);
  }
  const namesAt = boxAt + boxes * 12;
  if (byteLength <= namesAt) throw new Error('body file is cut short');
  let text = '';
  for (let i = namesAt; i < byteLength; i++) text += String.fromCharCode(view.getUint8(i));
  const slugs = text.split('\n');
  if (slugs.length !== muscleCount) throw new Error(`body file names ${slugs.length} muscles, not ${muscleCount}`);
  const muscles = rows.map((r, i) => {
    const slug = slugs[i]!;
    if (!known(slug)) throw new Error(`body file has an unknown muscle ${slug}`);
    return { ...r, slug };
  });
  return {
    muscles,
    vertexCount,
    triangleCount,
    vertices: new Uint8Array(buffer, byteOffset + vertexAt, vertexCount * VERTEX_BYTES),
    positions: new Int16Array(buffer, byteOffset + vertexAt, (vertexCount * VERTEX_BYTES) / 2),
    triangles: new Uint32Array(buffer, byteOffset + triangleAt, triangleCount * 3),
    boxes: new Int16Array(buffer, byteOffset + boxAt, boxes * 6),
    half,
  };
}
