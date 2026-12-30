/** Vectors of the phone's meaning model, for exercises and foods alike (ADRs 0027, 0053). RN-free. */
import { EMBEDDING_MODEL, packedVectorSchema, unpackVector } from '@swole/shared';

/** The on-device model, whatever runs it. */
export interface Embedder {
  /** Which model file: vectors from another model are never mixed in. */
  readonly model: string;
  embed: (text: string) => Promise<Float32Array>;
}

const unit = (v: Float32Array): Float32Array => {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i]! * v[i]!;
  n = Math.sqrt(n);
  if (n > 0) for (let i = 0; i < v.length; i++) v[i]! /= n;
  return v;
};

/** A stored vector as a unit vector. One this app can't read throws (ADR 0031). */
export const readVector = (packed: unknown): Float32Array => unit(unpackVector(packedVectorSchema.parse(packed), EMBEDDING_MODEL.dims));

/** The cosine of `query` with each of these unit vectors, in their order. */
export function cosines(query: ArrayLike<number>, vecs: readonly Float32Array[]): number[] {
  const q = unit(Float32Array.from(query));
  return vecs.map((v) => {
    let dot = 0;
    for (let j = 0; j < v.length; j++) dot += v[j]! * q[j]!;
    return dot;
  });
}
