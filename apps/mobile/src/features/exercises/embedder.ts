import { EMBEDDING_MODEL } from '@swole/shared';
import { createTextEmbedder } from 'react-native-executorch';
import { useLoadedModel } from '../models/loaded';
import { localPath } from '../models/native';
import { recordRun, timed } from '../models/timing';
import { serialEmbedder, type Embedder } from './meaning';

/** MiniLM on the phone (react-native-executorch), one call at a time (it refuses a second call while busy). */
async function loadEmbedder(): Promise<Embedder & { dispose: () => void }> {
  const e = await createTextEmbedder({ modelPath: localPath(EMBEDDING_MODEL.modelUrl), tokenizerPath: localPath(EMBEDDING_MODEL.tokenizerUrl) });
  const serial = serialEmbedder({ model: EMBEDDING_MODEL.id, embed: (text) => timed(() => e.embed(text), (ms) => recordRun('meaning', { ms })) });
  // Freed once the embedding under way has finished, never under it.
  return { model: serial.model, embed: serial.embed, dispose: () => void serial.close().then(e.dispose) };
}

/**
 * The on-device MiniLM embedder (ADR 0027), or null until its files are on the phone and loaded.
 * The app layout checks it against the catalogue's probe vectors before search uses it.
 */
export function useEmbedder(): Embedder | null {
  return useLoadedModel('meaning', loadEmbedder);
}
