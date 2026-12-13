import * as Crypto from 'expo-crypto';

/**
 * supabase-js uses `crypto.subtle.digest('SHA-256')` + `TextEncoder` for the PKCE S256 challenge
 * and silently downgrades to `plain` when they are missing (auth-js helpers.ts
 * generatePKCEChallenge). React Native has no WebCrypto, so we back the two functions it needs
 * with expo-crypto (https://docs.expo.dev/versions/latest/sdk/crypto/). No documented drop-in
 * exists (checked Supabase + Expo docs, 2026-12), hence this shim. Import before creating the client.
 */
type Digestable = Parameters<typeof Crypto.digest>[1];
const g = globalThis as unknown as { crypto?: Record<string, unknown> };
g.crypto ??= {};
g.crypto.getRandomValues ??= Crypto.getRandomValues;
g.crypto.subtle ??= {
  digest: (algorithm: string | { name: string }, data: Digestable) =>
    Crypto.digest((typeof algorithm === 'string' ? algorithm : algorithm.name) as Crypto.CryptoDigestAlgorithm, data),
};
