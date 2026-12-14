import type { Assistant } from './assistant';

/**
 * The on-device assistant (Hammer 2.1 0.5B, ADR 0027), or null when there is none: not turned on,
 * not downloaded, or this build has no model runtime.
 *
 * NOT BUILT YET: it runs on react-native-executorch (`useLLM` with JSON-schema constraints from
 * `compileJsonSchemaConstraints`), waiting for the user's yes to add the package. Until then this
 * returns null and search never asks it.
 */
export function useAssistant(): Assistant | null {
  return null;
}
