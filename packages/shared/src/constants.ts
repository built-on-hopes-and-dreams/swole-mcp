export const APP_NAME = 'Swole';

/**
 * Bump whenever an API response shape changes. Devices drop their persisted query cache when it
 * differs (TanStack `buster`), so old cached data never meets new code. History:
 * 1 auth /me · 2 /me with `profile` (onboarding) · 3 no re-check of restored caches, strict units (ADR 0031)
 * 4 a friend's workout carries the set types its owner counts (ADR 0068) · 5 height in the body measurements' unit (ADR 0073)
 * 6 a post carries its photos and videos (ADR 0088)
 */
export const API_CONTRACT_VERSION = 6;
