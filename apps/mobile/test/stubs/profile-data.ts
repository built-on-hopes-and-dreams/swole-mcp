// Stands in for src/features/profile/data.ts in render tests: its picture and sign-in modules need the native runtime.
import { resolveUnits } from '@swole/shared';

export const useProfile = () => ({ units: resolveUnits({ system: 'metric', custom: {} }), profile: { sex: 'unspecified', birthDate: '1997-03-02', bodyMassKg: null } });
