// Stands in for src/lib/env.ts in render tests: the real one throws without a build's .env. The legal
// contacts read the same variables as the real one, so a test can set them.
export const env = { apiBaseUrl: 'http://test.invalid', supabaseUrl: 'http://test.invalid', supabasePublishableKey: 'sb_publishable_test', releaseUrl: 'http://test.invalid/latest.json' };
export const legalContacts = () => ({
  grievance: process.env.EXPO_PUBLIC_GRIEVANCE_CONTACT || null,
  privacyPolicyUrl: process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL || null,
});
