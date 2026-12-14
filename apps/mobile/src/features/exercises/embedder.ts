import type { Embedder } from './meaning';

/**
 * The on-device MiniLM embedder (ADR 0027), or null when there is none.
 *
 * NOT BUILT YET: it runs on react-native-executorch, which is waiting for the user's yes to add
 * (with react-native-blob-util). Until then this returns null and search uses words, chips and
 * context only. Replace the body with `useTextEmbedder` over `EMBEDDING_MODEL` (@swole/shared), wrapped once in
 * `serialEmbedder` so the query box and background embedding never call the model at the same time.
 */
export function useEmbedder(): Embedder | null {
  return null;
}
