const required = (name: string, value: string | undefined) => {
  if (!value) throw new Error(`Missing ${name}. Copy apps/mobile/.env.example to apps/mobile/.env`);
  return value;
};

// EXPO_PUBLIC_* must be referenced statically to be inlined by Metro.
export const env = {
  apiBaseUrl: required('EXPO_PUBLIC_API_BASE_URL', process.env.EXPO_PUBLIC_API_BASE_URL),
  supabaseUrl: required('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabasePublishableKey: required('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  /** Where the newest Android build's release is described (shared release.ts, ADR 0085). */
  releaseUrl: required('EXPO_PUBLIC_RELEASE_URL', process.env.EXPO_PUBLIC_RELEASE_URL),
};

/**
 * Who answers privacy questions and grievances, and the privacy policy (DPDP Act 2023; Play's Health
 * apps declaration needs the policy). The owner sets both for a build; consent notices show them, and
 * say plainly when a build has none.
 */
export const legalContacts = () => ({
  grievance: process.env.EXPO_PUBLIC_GRIEVANCE_CONTACT || null,
  privacyPolicyUrl: process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL || null,
});
