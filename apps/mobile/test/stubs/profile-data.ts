// Stands in for src/features/profile/data.ts in render tests: its picture and sign-in modules need the native runtime.
import { resolveUnits } from '@swole/shared';

export const useProfile = () => ({ units: resolveUnits({ system: 'metric', custom: {} }) });
