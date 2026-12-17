// Stands in for src/lib/haptics.ts in render tests: expo-haptics needs Expo's native runtime,
// which Node doesn't have. Records each kind played so a test can check it.
import type { HapticKind } from '../../src/lib/haptics';

export const played: HapticKind[] = [];
export const haptic = (kind: HapticKind) => {
  played.push(kind);
};
