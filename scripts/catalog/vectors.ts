// Catalogue vectors for meaning search (ADR 0027). Three steps, so the embedding runs in the
// ExecuTorch Python runtime with the exact .pte and tokenizer the phone downloads:
//   1. npm run catalog:vectors -- texts /tmp/vector-texts.json      texts + hashes to embed
//   2. python3 -I scripts/catalog/embed.py /tmp/vector-texts.json <model.pte> <tokenizer.json> /tmp/vectors.json
//   3. npm run catalog:vectors -- pack /tmp/vectors.json             writes the bundled pack
// The pack lands next to the catalogue snapshot; `staleVectorRows` says which rows need a new run.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGREEMENT_PROBES,
  EMBEDDING_MODEL,
  exerciseSearchText,
  packVector,
  staleVectorRows,
  textHash,
  vectorPackSchema,
  type Exercise,
  type VectorPack,
} from '@swole/shared';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SNAPSHOT = join(root, 'apps/mobile/src/features/exercises/catalog-snapshot.json');
export const VECTORS = join(root, 'apps/mobile/src/features/exercises/catalog-vectors.json');

interface Snapshot {
  version: number;
  exercises: Exercise[];
}
const snapshot = (): Snapshot => JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Snapshot;

export interface VectorTexts {
  model: string;
  version: number;
  probes: string[];
  rows: { id: string; text: string; textHash: string }[];
}
export interface EmbeddedVectors {
  model: string;
  version: number;
  rows: Record<string, number[]>;
  probes: Record<string, number[]>;
}

export function vectorTexts(): VectorTexts {
  const { version, exercises } = snapshot();
  return {
    model: EMBEDDING_MODEL.id,
    version,
    probes: [...AGREEMENT_PROBES],
    rows: exercises.map((e) => {
      const text = exerciseSearchText(e);
      return { id: e.id, text, textHash: textHash(text) };
    }),
  };
}

export function packVectors(texts: VectorTexts, embedded: EmbeddedVectors): VectorPack {
  if (embedded.model !== texts.model) throw new Error(`vectors are for ${embedded.model}, expected ${texts.model}`);
  const check = (v: number[] | undefined, what: string) => {
    if (!v || v.length !== EMBEDDING_MODEL.dims) throw new Error(`${what}: expected ${EMBEDDING_MODEL.dims} values, got ${v?.length ?? 'none'}`);
    return v;
  };
  const rows: VectorPack['rows'] = {};
  for (const r of texts.rows) rows[r.id] = { ...packVector(check(embedded.rows[r.id], r.id)), textHash: r.textHash };
  return vectorPackSchema.parse({
    model: texts.model,
    dims: EMBEDDING_MODEL.dims,
    version: texts.version,
    rows,
    probes: texts.probes.map((text) => ({ text, vector: packVector(check(embedded.probes[text], `probe "${text}"`)) })),
  });
}

/** Rows of the current snapshot that have no vector or a stale one. */
export function staleRows(): string[] {
  const pack = vectorPackSchema.parse(JSON.parse(readFileSync(VECTORS, 'utf8')));
  return staleVectorRows(pack, snapshot().exercises);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, file] = process.argv.slice(2);
  if (cmd === 'texts' && file) {
    writeFileSync(file, JSON.stringify(vectorTexts()));
    console.log(`wrote ${file}`);
  } else if (cmd === 'pack' && file) {
    const pack = packVectors(vectorTexts(), JSON.parse(readFileSync(file, 'utf8')) as EmbeddedVectors);
    writeFileSync(VECTORS, `${JSON.stringify(pack)}\n`);
    console.log(`wrote ${Object.keys(pack.rows).length} vectors to ${VECTORS}`);
  } else if (cmd === 'check') {
    const stale = staleRows();
    if (stale.length) {
      console.error(`${stale.length} catalogue rows need new vectors (npm run catalog:vectors -- texts …): ${stale.slice(0, 10).join(', ')}`);
      process.exit(1);
    }
    console.log('catalogue vectors are current');
  } else {
    console.error('usage: vectors.ts texts <out.json> | pack <vectors.json> | check');
    process.exit(2);
  }
}
