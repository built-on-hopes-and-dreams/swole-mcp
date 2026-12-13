export const APP_NAME = 'Swole';

/**
 * Bump whenever an API response shape changes. Devices drop their persisted query cache when it
 * differs (TanStack `buster`), so old cached data never meets new code. History:
 * 1 auth /me · 2 /me with `profile` (onboarding)
 */
export const API_CONTRACT_VERSION = 2;
