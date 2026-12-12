import { Asset } from "expo-asset";
import {
  isMuscleSlug,
  MUSCLE_SLUGS,
  type MuscleSlug,
} from "@swole-gpt/domain/muscles";
import { pickChunkBounds } from "./pick-muscle";

const PICK_BIN = require("../../../assets/body/muscles-pick.bin") as number;

const MAGIC = 0x4b43504d; // 'MPCK' little-endian
const VERSION = 1;

export type Vec3 = [number, number, number];

export type MusclePickMesh = {
  min: Vec3;
  max: Vec3;
  positions: Float32Array;
  indices: Uint16Array;
  /**
   * Per chunk of `PICK_CHUNK_TRIANGLES` (pick-muscle.ts) triangles: minX,
   * minY, minZ, maxX, maxY, maxZ. Lets a pick skip whole chunks the ray
   * misses instead of testing every triangle (the atlas has ~200k).
   */
  chunkBounds: Float32Array;
};

export type MusclePickAtlas = Record<MuscleSlug, MusclePickMesh>;

function readAscii(view: DataView, offset: number, length: number): string {
  let text = "";
  for (let i = 0; i < length; i += 1) {
    text += String.fromCharCode(view.getUint8(offset + i));
  }
  return text;
}

export function parseMusclePickAtlas(buffer: ArrayBuffer): MusclePickAtlas {
  const view = new DataView(buffer);
  if (view.byteLength < 8 || view.getUint32(0, true) !== MAGIC) {
    throw new Error("muscle pick mesh is not MPCK");
  }
  const version = view.getUint16(4, true);
  if (version !== VERSION) {
    throw new Error(`unsupported muscle pick version ${version}`);
  }
  const count = view.getUint16(6, true);
  const atlas = {} as MusclePickAtlas;
  let offset = 8;
  for (let i = 0; i < count; i += 1) {
    const nameLen = view.getUint8(offset);
    offset += 1;
    const name = readAscii(view, offset, nameLen);
    offset += nameLen;
    if (!isMuscleSlug(name)) {
      throw new Error(`pick mesh has unknown slug ${name}`);
    }
    const min: Vec3 = [
      view.getFloat32(offset, true),
      view.getFloat32(offset + 4, true),
      view.getFloat32(offset + 8, true),
    ];
    const max: Vec3 = [
      view.getFloat32(offset + 12, true),
      view.getFloat32(offset + 16, true),
      view.getFloat32(offset + 20, true),
    ];
    offset += 24;
    const vertCount = view.getUint32(offset, true);
    offset += 4;
    const positions = new Float32Array(vertCount * 3);
    const spanX = max[0] - min[0];
    const spanY = max[1] - min[1];
    const spanZ = max[2] - min[2];
    for (let v = 0; v < vertCount; v += 1) {
      const qx = view.getUint16(offset, true);
      const qy = view.getUint16(offset + 2, true);
      const qz = view.getUint16(offset + 4, true);
      offset += 6;
      const o = v * 3;
      positions[o] = min[0] + (qx / 65535) * spanX;
      positions[o + 1] = min[1] + (qy / 65535) * spanY;
      positions[o + 2] = min[2] + (qz / 65535) * spanZ;
    }
    const faceCount = view.getUint32(offset, true);
    offset += 4;
    const indices = new Uint16Array(faceCount * 3);
    for (let f = 0; f < faceCount * 3; f += 1) {
      indices[f] = view.getUint16(offset, true);
      offset += 2;
    }
    atlas[name] = {
      min,
      max,
      positions,
      indices,
      chunkBounds: pickChunkBounds(positions, indices),
    };
  }
  for (const slug of MUSCLE_SLUGS) {
    if (atlas[slug] == null) {
      throw new Error(`pick mesh missing ${slug}`);
    }
  }
  return atlas;
}

let atlasPromise: Promise<MusclePickAtlas> | null = null;

export function loadMusclePickAtlas(): Promise<MusclePickAtlas> {
  if (atlasPromise == null) {
    atlasPromise = (async () => {
      const [asset] = await Asset.loadAsync(PICK_BIN);
      const uri = asset.localUri ?? asset.uri;
      const response = await fetch(uri);
      if (!response.ok) {
        throw new Error(`failed to load muscle pick mesh (${response.status})`);
      }
      return parseMusclePickAtlas(await response.arrayBuffer());
    })().catch((error) => {
      atlasPromise = null;
      throw error;
    });
  }
  return atlasPromise;
}
